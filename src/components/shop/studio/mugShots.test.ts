import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The life of the one shared 3D mug behind the template thumbnails. */
const made: { dispose: ReturnType<typeof vi.fn>; shoot: ReturnType<typeof vi.fn>; lose: () => void }[] = [];
let fail: Error | null = null;
vi.mock("./mugShooter", () => ({
  createMugShooter: async (onLost: () => void) => {
    if (fail) throw fail;
    const s = { dispose: vi.fn(), shoot: vi.fn(async () => ({}) as HTMLCanvasElement), lose: onLost };
    made.push(s);
    return s;
  },
}));

type Mod = typeof import("./mugShots");
let m: Mod;
const REQ = {} as Parameters<Mod["takeMugShot"]>[0];

describe("shared 3D mug of the thumbnails", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    made.length = 0;
    fail = null;
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response()));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    m = await import("./mugShots");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const go = (ms = 100) => vi.advanceTimersByTimeAsync(ms);

  it("starts only when a thumbnail asks, once for the whole gallery", async () => {
    const leave = m.holdMugShots();
    await go();
    expect(made).toHaveLength(0);
    expect(await m.takeMugShot(REQ)).toBeNull();
    for (let i = 0; i < 20; i++) m.wantMugShots();
    await go();
    m.wantMugShots();
    await go();
    expect(made).toHaveLength(1);
    expect(m.mugShotsState()).toBe("ready");
    expect(await m.takeMugShot(REQ)).not.toBeNull();
    leave();
  });

  it("gives the context back when the last gallery goes, and starts anew for the next", async () => {
    const a = m.holdMugShots();
    m.wantMugShots();
    await go();
    const b = m.holdMugShots();
    a();
    await go();
    expect(made[0]!.dispose).not.toHaveBeenCalled();
    b();
    // A new one at once (Strict Mode, the next gallery) keeps it.
    const c = m.holdMugShots();
    await go();
    expect(made[0]!.dispose).not.toHaveBeenCalled();
    c();
    await go();
    expect(made[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(m.mugShotsState()).toBe("loading");
    const d = m.holdMugShots();
    m.wantMugShots();
    await go();
    expect(made).toHaveLength(2);
    d();
  });

  it("left before it was ready: what arrives is thrown away", async () => {
    const leave = m.holdMugShots();
    m.wantMugShots();
    leave();
    await go();
    expect(made.every((s) => s.dispose.mock.calls.length === 1)).toBe(true);
    expect(m.mugShotsState()).toBe("loading");
  });

  it("a lost context comes back; lost again and again the mug is drawn", async () => {
    const leave = m.holdMugShots();
    m.wantMugShots();
    await go();
    made[0]!.lose();
    expect(m.mugShotsState()).toBe("loading");
    expect(made[0]!.dispose).toHaveBeenCalledTimes(1);
    await go(1500);
    expect(m.mugShotsState()).toBe("ready");
    made[1]!.lose();
    await go(1500);
    made[2]!.lose();
    await go(1500);
    expect(m.mugShotsState()).toBe("off");
    expect(made).toHaveLength(3);
    leave();
  });

  it("no 3D or no model: off, the mug is drawn; tried again with the next gallery", async () => {
    fail = new Error("no webgl");
    const leave = m.holdMugShots();
    m.wantMugShots();
    await go();
    expect(m.mugShotsState()).toBe("off");
    leave();
    await go();
    expect(m.mugShotsState()).toBe("loading");
  });

  it("a model that is slow to come: the mug is drawn meanwhile, then the 3D takes over", async () => {
    let arrive = () => undefined as void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((ok) => (arrive = () => ok(new Response())))));
    const leave = m.holdMugShots();
    m.wantMugShots();
    await go(1000);
    expect(m.mugShotsState()).toBe("loading");
    await go(6000);
    expect(m.mugShotsState()).toBe("slow");
    expect(await m.takeMugShot(REQ)).toBeNull();
    arrive();
    await go();
    expect(m.mugShotsState()).toBe("ready");
    leave();
  });

  it("a model that is missing: off, no 3D is started", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const leave = m.holdMugShots();
    m.wantMugShots();
    await go();
    expect(m.mugShotsState()).toBe("off");
    expect(made).toHaveLength(0);
    leave();
  });

  it("a shot that fails turns it off", async () => {
    const leave = m.holdMugShots();
    m.wantMugShots();
    await go();
    made[0]!.shoot.mockRejectedValueOnce(new Error("404"));
    expect(await m.takeMugShot(REQ)).toBeNull();
    expect(m.mugShotsState()).toBe("off");
    leave();
  });
});
