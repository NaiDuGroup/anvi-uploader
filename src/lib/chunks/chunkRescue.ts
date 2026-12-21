/**
 * Code chunks that never arrive. A browser keeps one HTTP/2 connection per
 * site; when that connection dies silently (seen live on print.anvi.md,
 * 2026-12-21), every request on it waits — the chunk, a second request for the
 * same chunk, a page reload too — until the browser finds out by itself.
 * Our other host serves the same files and has a connection of its own in every
 * browser (one without credentials to the same host has it in Chrome only), so a
 * chunk still pending after `RESCUE_AFTER_MS` is fetched from there and run; webpack resolves the waiting `import()` whichever tag brought the
 * code, and ignores a chunk that comes twice.
 *
 * The first request is never cancelled: on a slow phone it may be on its way.
 * A tiny request on the usual connection tells the two apart: when that one
 * answers, the network is only slow and the copies are dropped.
 */

export const RESCUE_AFTER_MS = 6500;
/** The next chunks, once a copy has come before its original: the Studio loads in several steps, each would wait again. */
export const RESCUE_SOON_MS = 1000;
const SOON_FOR_MS = 60_000;
/** By then a tiny request has answered over a connection that works, and the copies are here over a good network. */
export const SLOW_AFTER_MS = 3000;
/** Asked a second time after 10 s of silence, Chrome checks the connection and closes a dead one. */
const PING_AGAIN_MS = 5000;
const NEXT_ROUND_MS = 14_000;
const MAX_ROUNDS = 4;
/** The other host is silent too: the page's own is asked as well. */
export const OWN_HOST_AFTER_MS = 4000;
/** How long a GET may take before it is asked for over the other connection as well. */
export const GET_AGAIN_MS = 2500;
const PING_URL = "/favicon-16x16.png";
const CHUNK_PATH = "/_next/static/chunks/";

/** One deployment behind both; each has its own certificate, so browsers never share a connection between them. */
const OTHER_HOST: Record<string, string> = { "print.anvi.md": "anvi.md", "anvi.md": "print.anvi.md", "www.anvi.md": "print.anvi.md" };

/** The same address on our other host; null where there is none (previews, local). */
export function onOtherHost(url: string, page: string): string | null {
  const u = new URL(url, page);
  const host: string | undefined = OTHER_HOST[u.host];
  if (!host) return null;
  u.host = host;
  return u.href;
}

/** The first answer of two requests; the second goes out when the first fails or takes `wait` ms. Fails when both do. */
function either(first: () => Promise<Response>, second: () => Promise<Response>, wait: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    let lost = 0;
    let asked = false;
    const again = () => {
      if (asked) return;
      asked = true;
      clearTimeout(late);
      second().then(resolve, fail);
    };
    const fail = (e: unknown) => (++lost === 2 ? reject(e) : again());
    const late = setTimeout(again, wait);
    first().then((r) => {
      clearTimeout(late);
      resolve(r);
    }, fail);
  });
}

/** What the rescue needs of a script tag. */
export interface ChunkTag {
  src: string;
  noModule?: boolean;
  /** Webpack takes its tag away once it has loaded or failed. */
  isConnected: boolean;
}

export interface RescueEnv {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** `onOtherHost` for this page. */
  otherHost?: (url: string) => string | null;
  /** Runs the code of the chunk `src`. */
  run: (code: string, src: string) => void;
}

/** The same file under another address: not the browser's stuck copy of it. */
export const chunkAgainUrl = (src: string, n: number): string => `${src}${src.includes("?") ? "&" : "?"}again=${n}`;

export function createChunkRescue(env: RescueEnv) {
  const pending = new Map<ChunkTag, { rounds: number; next: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let silent = false;
  let soonUntil = 0;

  const settle = (tag: ChunkTag): void => void pending.delete(tag);
  const waiting = (tag: ChunkTag): boolean => {
    if (!tag.isConnected) settle(tag);
    return pending.has(tag);
  };

  function arm(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    const next: number = Math.min(...[...pending].filter(([tag, p]) => waiting(tag) && p.rounds < MAX_ROUNDS).map(([, p]) => p.next));
    if (Number.isFinite(next)) timer = setTimeout(tick, Math.max(0, next - Date.now()));
  }

  function tick(): void {
    // Chunks of one import are asked for together: they go together.
    void round([...pending].filter(([tag, p]) => waiting(tag) && p.rounds < MAX_ROUNDS && p.next <= Date.now() + 1000).map(([tag]) => tag), false);
  }

  /** Past the usual connection. Without credentials: the answer is the same for everybody. */
  function past(url: string, signal?: AbortSignal): Promise<Response> {
    const own = () => env.fetch(url, { credentials: "omit", signal });
    const other: string | null = env.otherHost?.(url) ?? null;
    if (!other) return own();
    const there = async () => {
      const r = await env.fetch(other, { credentials: "omit", signal });
      if (!r.ok) throw new Error(`${r.status} ${other}`);
      return r;
    };
    return either(there, own, OWN_HOST_AFTER_MS);
  }

  async function copy(tag: ChunkTag, n: number, signal: AbortSignal): Promise<void> {
    try {
      const r = await past(chunkAgainUrl(tag.src, n), signal);
      if (!r.ok || !/javascript/.test(r.headers.get("content-type") ?? "")) return;
      const code: string = await r.text();
      if (!waiting(tag)) return;
      settle(tag);
      soonUntil = Date.now() + SOON_FOR_MS;
      env.run(code, tag.src);
    } catch {
      /* the first request may still come, or the next round */
    }
  }

  async function round(tags: ChunkTag[], insist: boolean): Promise<void> {
    if (tags.length > 0) {
      const quit = new AbortController();
      let answered = false;
      const ping = () =>
        void env.fetch(`${PING_URL}?ping=${Date.now()}`, { method: "HEAD", cache: "no-store" }).then(
          () => {
            answered = true;
            silent = false;
          },
          // Refused or closed: the browser knows, and the next request gets a new connection.
          () => (answered = true),
        );
      ping();
      const slow = setTimeout(() => {
        if (!answered) silent = true;
        else if (!insist) quit.abort();
      }, SLOW_AFTER_MS);
      setTimeout(() => answered || ping(), PING_AGAIN_MS);
      const copies = tags.map((tag) => {
        const p = pending.get(tag)!;
        p.rounds++;
        p.next = Date.now() + NEXT_ROUND_MS;
        return copy(tag, p.rounds, quit.signal);
      });
      arm();
      await Promise.all(copies);
      if (answered) clearTimeout(slow);
    } else arm();
  }

  return {
    /** A chunk's script tag was put on the page. */
    watch(tag: ChunkTag): void {
      if (tag.noModule || !tag.src.includes(CHUNK_PATH) || pending.has(tag)) return;
      const now: number = Date.now();
      pending.set(tag, { rounds: 0, next: now + (now < soonUntil ? RESCUE_SOON_MS : RESCUE_AFTER_MS) });
      if (!timer || now < soonUntil) arm();
    },
    settle,
    /** The customer asked: every pending chunk again now, whatever the network is like. */
    now: (): Promise<void> => round([...pending.keys()].filter(waiting), true),
    /**
     * A GET with the same answer for everybody, not kept waiting by a dead
     * connection: asked again past it, without credentials, when it takes long or fails.
     */
    get: (url: string): Promise<Response> => either(() => env.fetch(url), () => past(url), silent ? 0 : GET_AGAIN_MS),
  };
}

const browser = createChunkRescue({
  fetch: (url, init) => fetch(url, init),
  otherHost: (url) => onOtherHost(url, window.location.href),
  run: (code, src) => {
    const url: string = URL.createObjectURL(new Blob([code, `\n//# sourceURL=${src}`], { type: "text/javascript" }));
    const el = document.createElement("script");
    el.src = url;
    el.onload = el.onerror = () => {
      URL.revokeObjectURL(url);
      el.remove();
    };
    document.head.append(el);
  },
});

export const rescueChunksNow = browser.now;
export const getEitherWay = browser.get;

let watching = false;
/** Watches the script tags of this page from now on. Not in development: a chunk being compiled is slow there. */
export function watchChunks(): void {
  if (watching || typeof window === "undefined" || process.env.NODE_ENV !== "production") return;
  watching = true;
  const settled = (e: Event) => e.target instanceof HTMLScriptElement && browser.settle(e.target);
  document.addEventListener("load", settled, true);
  document.addEventListener("error", settled, true);
  // Those of the page itself are all here by its `load`; webpack's own tags may still be waiting then.
  const loaded: boolean = document.readyState === "complete";
  for (const s of document.scripts) if (s.src && (s.dataset.webpack || !loaded) && performance.getEntriesByName(s.src).length === 0) browser.watch(s);
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n instanceof HTMLScriptElement) browser.watch(n);
  }).observe(document.head, { childList: true });
}
