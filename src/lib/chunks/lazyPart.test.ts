import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETRY_PAUSES_MS, TELL_AFTER_FAILURES, lazyPart } from "./lazyPart";

const missing = () => Promise.reject(Object.assign(new Error("Loading chunk 7 failed."), { name: "ChunkLoadError" }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {});
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lazyPart", () => {
  it("loads once for all callers", async () => {
    const part = lazyPart(vi.fn());
    const get = vi.fn(async () => "editor");
    const seen = vi.fn();
    part.subscribe(seen);
    expect(await Promise.all([part.load(get), part.load(get)])).toEqual(["editor", "editor"]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(part.state()).toBe("done");
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("on the server it only passes through", async () => {
    vi.stubGlobal("window", undefined);
    const get = vi.fn(async () => 1);
    const part = lazyPart(vi.fn());
    await part.load(get);
    await part.load(get);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("tries a failed load again by itself, then tells, and still opens later", async () => {
    const part = lazyPart(vi.fn());
    let online = false;
    const get = vi.fn(() => (online ? Promise.resolve("editor") : missing()));
    const got = part.load(get);
    await vi.advanceTimersByTimeAsync(0);
    expect(part.state()).toBe("loading");
    await vi.advanceTimersByTimeAsync(RETRY_PAUSES_MS[0] + RETRY_PAUSES_MS[1]);
    expect(get).toHaveBeenCalledTimes(TELL_AFTER_FAILURES);
    expect(part.state()).toBe("failed");
    online = true;
    await vi.advanceTimersByTimeAsync(RETRY_PAUSES_MS[2]);
    expect(await got).toBe("editor");
    expect(part.state()).toBe("done");
  });

  it("the button: a failed load starts at once, a hanging one has its chunks asked for again", async () => {
    const rescue = vi.fn();
    const failed = lazyPart(rescue);
    const get = vi.fn(missing);
    void failed.load(get);
    await vi.advanceTimersByTimeAsync(0);
    failed.retry();
    expect(get).toHaveBeenCalledTimes(2);
    expect(rescue).not.toHaveBeenCalled();

    const hanging = lazyPart(rescue);
    const stuck = vi.fn(() => new Promise<never>(() => undefined));
    void hanging.load(stuck);
    hanging.retry();
    expect(rescue).toHaveBeenCalledTimes(1);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("goes on when the button is pressed after the last try of its own", async () => {
    const part = lazyPart(vi.fn());
    const get = vi.fn(missing);
    void part.load(get);
    await vi.advanceTimersByTimeAsync(3_600_000);
    const tries = get.mock.calls.length;
    expect(tries).toBeLessThan(30);
    part.retry();
    expect(get).toHaveBeenCalledTimes(tries + 1);
  });

  it("a fault in the code itself is not hidden", async () => {
    const part = lazyPart(vi.fn());
    await expect(part.load(() => Promise.reject(new TypeError("x is not a function")))).rejects.toThrow("x is not a function");
  });
});
