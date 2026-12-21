import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET_AGAIN_MS, RESCUE_AFTER_MS, RESCUE_SOON_MS, OWN_HOST_AFTER_MS, SLOW_AFTER_MS, chunkAgainUrl, createChunkRescue, onOtherHost, type ChunkTag } from "./chunkRescue";

const SRC = "https://x.test/_next/static/chunks/12-ab.js?dpl=d1";
const tag = (src = SRC): ChunkTag => ({ src, isConnected: true });
const js = (code: string) => new Response(code, { headers: { "content-type": "application/javascript" } });
const never = (signal?: AbortSignal | null) => new Promise<Response>((_, no) => signal?.addEventListener("abort", () => no(new Error("aborted"))));

/** `usual`: the connection of the page answers; `other`: what comes over the one without credentials. */
function site(usual: boolean, other: (url: string, init: RequestInit) => Promise<Response>) {
  const asked: { url: string; omit: boolean; signal?: AbortSignal | null }[] = [];
  const ran: string[] = [];
  const r = createChunkRescue({
    fetch: (url, init = {}) => {
      const omit = init.credentials === "omit";
      asked.push({ url, omit, signal: init.signal });
      return omit ? other(url, init) : usual ? Promise.resolve(new Response("ok")) : never();
    },
    run: (code) => void ran.push(code),
  });
  const copies = () => asked.filter((a) => a.omit);
  return { r, asked, ran, copies };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("chunkAgainUrl", () => {
  it("keeps the deployment and changes the address", () => {
    expect(chunkAgainUrl(SRC, 2)).toBe(`${SRC}&again=2`);
    expect(chunkAgainUrl("/a.js", 1)).toBe("/a.js?again=1");
  });
});

describe("onOtherHost", () => {
  it("each of our two sites has the other; nowhere else", () => {
    expect(onOtherHost("https://print.anvi.md/_next/static/chunks/1.js?dpl=d1&again=1", "https://print.anvi.md/mug")).toBe("https://anvi.md/_next/static/chunks/1.js?dpl=d1&again=1");
    expect(onOtherHost("/api/mug-products", "https://anvi.md/studio/mug?new=1")).toBe("https://print.anvi.md/api/mug-products");
    expect(onOtherHost("/a.js", "http://localhost:3000/mug")).toBeNull();
    expect(onOtherHost("/a.js", "https://x-git-y.vercel.app/mug")).toBeNull();
  });
});

describe("past a dead connection through the other host", () => {
  /** Safari, Firefox: without credentials the page's own host is on the same dead connection. */
  function sites(there: () => Promise<Response>, own: () => Promise<Response> = () => never()) {
    const asked: string[] = [];
    const ran: string[] = [];
    const r = createChunkRescue({
      fetch: (url, init = {}) => {
        if (init.credentials !== "omit") return never();
        asked.push(url);
        return url.startsWith("https://there.test") ? there() : own();
      },
      otherHost: (url) => url.replace("x.test", "there.test"),
      run: (code) => void ran.push(code),
    });
    return { r, asked, ran };
  }

  it("the chunk comes from there, the page's own host is not asked", async () => {
    const s = sites(async () => js("there"));
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS + 60_000);
    expect(s.ran).toEqual(["there"]);
    expect(s.asked).toEqual(["https://there.test/_next/static/chunks/12-ab.js?dpl=d1&again=1"]);
  });

  it("not found or refused there: the page's own host at once; silent there: a little later", async () => {
    for (const [there, wait] of [
      [async () => new Response("gone", { status: 404 }), 0],
      [async () => Promise.reject(new Error("refused")), 0],
      [() => never(), OWN_HOST_AFTER_MS],
    ] as const) {
      const s = sites(there, async () => js("own"));
      s.r.watch(tag());
      await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS + wait);
      expect(s.ran).toEqual(["own"]);
    }
  });

  it("a GET as well", async () => {
    const s = sites(async () => new Response("sizes"));
    const got = s.r.get("https://x.test/api/mug-products");
    await vi.advanceTimersByTimeAsync(GET_AGAIN_MS);
    expect(await (await got).text()).toBe("sizes");
  });
});

describe("chunk rescue", () => {
  it("asks for nothing when the chunks arrive in time", async () => {
    const s = site(true, async () => js("1"));
    const [loaded, removed] = [tag(), tag(SRC.replace("12", "13"))];
    s.r.watch(loaded);
    s.r.watch(removed);
    s.r.settle(loaded);
    removed.isConnected = false;
    await vi.advanceTimersByTimeAsync(200_000);
    expect(s.asked).toEqual([]);
  });

  it("leaves other scripts and the old browsers' polyfills alone", async () => {
    const s = site(true, async () => js("1"));
    s.r.watch(tag("https://maps.test/api.js"));
    s.r.watch({ ...tag(), noModule: true });
    await vi.advanceTimersByTimeAsync(200_000);
    expect(s.asked).toEqual([]);
  });

  it("dead connection: the chunk comes over another one and runs once", async () => {
    const s = site(false, async () => js("code"));
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS - 1);
    expect(s.asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.ran).toEqual(["code"]);
    expect(s.copies().map((a) => a.url)).toEqual([`${SRC}&again=1`]);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(s.copies()).toHaveLength(1);
  });

  it("the chunks of the next step do not wait as long again", async () => {
    const s = site(false, async (url) => js(url.includes("/13-") ? "second" : "first"));
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS);
    s.r.watch(tag(SRC.replace("12-", "13-")));
    await vi.advanceTimersByTimeAsync(RESCUE_SOON_MS);
    expect(s.ran).toEqual(["first", "second"]);
  });

  it("dead connection and slow network: the copy is not cut off", async () => {
    const s = site(false, () => new Promise((ok) => setTimeout(() => ok(js("late")), 9000)));
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS + 9000);
    expect(s.ran).toEqual(["late"]);
  });

  it("only slow (the usual connection answers): the copies are dropped, a few rounds at most", async () => {
    const s = site(true, (_, init) => never(init.signal));
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS + SLOW_AFTER_MS - 1);
    expect(s.copies()[0]!.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.copies()[0]!.signal!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(s.copies()).toHaveLength(4);
    expect(s.copies().every((c) => c.signal!.aborted)).toBe(true);
  });

  it("does not run what came after the first request did, nor an error page", async () => {
    let answer!: (r: Response) => void;
    const s = site(false, () => new Promise((ok) => (answer = ok)));
    const t = tag();
    s.r.watch(t);
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS);
    t.isConnected = false;
    answer(js("twice"));
    await vi.advanceTimersByTimeAsync(0);
    expect(s.ran).toEqual([]);

    const html = site(false, async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    html.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS);
    expect(html.ran).toEqual([]);
  });

  it("the button asks at once and waits for a slow network", async () => {
    const s = site(true, () => new Promise((ok) => setTimeout(() => ok(js("asked")), 6000)));
    s.r.watch(tag());
    void s.r.now();
    expect(s.copies()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(s.ran).toEqual(["asked"]);
  });
});

describe("a GET over either connection", () => {
  it("asks once when the answer comes", async () => {
    const s = site(true, async () => new Response("other"));
    expect(await (await s.r.get("/api/x")).text()).toBe("ok");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.asked).toHaveLength(1);
  });

  it("asks over the other connection when the usual one is silent", async () => {
    const s = site(false, async () => new Response("other"));
    const got = s.r.get("/api/x");
    await vi.advanceTimersByTimeAsync(GET_AGAIN_MS);
    expect(await (await got).text()).toBe("other");
  });

  it("at once when the connection is known to be dead", async () => {
    const s = site(false, () => never());
    s.r.watch(tag());
    await vi.advanceTimersByTimeAsync(RESCUE_AFTER_MS + SLOW_AFTER_MS);
    const before = s.copies().length;
    void s.r.get("/api/x");
    await vi.advanceTimersByTimeAsync(0);
    expect(s.copies()).toHaveLength(before + 1);
  });

  it("fails only when both do", async () => {
    let n = 0;
    const r = createChunkRescue({ fetch: async () => Promise.reject(new Error(`off ${++n}`)), run: () => undefined });
    await expect(r.get("/api/x")).rejects.toThrow("off 2");
  });
});
