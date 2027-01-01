import { describe, expect, it } from "vitest";
import { UPLOAD_PAUSES_MS, UploadFailure, UploadQueue, type UploadJob } from "./uploadQueue";

/** A queue with a clock and a network of its own; every upload waits for `ok` / `fail`. */
function setup() {
  let now = 0;
  let online = true;
  const back = new Set<() => void>();
  const timers: { at: number; go: () => void }[] = [];
  const running = new Map<string, { ok: () => void; fail: (e?: unknown) => void; signal: AbortSignal; part: (n: number) => void }>();
  const calls: string[] = [];
  let most = 0;
  const queue = new UploadQueue({
    upload: (file, { signal, onProgress }) => {
      calls.push(file.name);
      const run = new Promise<{ fileName: string; fileUrl: string }>((resolve, reject) => {
        const end = (): void => void running.delete(file.name);
        running.set(file.name, {
          ok: () => (end(), resolve({ fileName: file.name, fileUrl: `key-${calls.length}-${file.name}` })),
          fail: (e) => (end(), reject(e ?? new Error("network"))),
          signal,
          part: onProgress,
        });
      });
      most = Math.max(most, running.size);
      return run;
    },
    sleep: (ms, signal) =>
      new Promise((resolve) => {
        timers.push({ at: now + ms, go: resolve });
        signal.addEventListener("abort", () => resolve());
      }),
    now: () => now,
    online: () => online,
    whenOnline: (cb) => {
      back.add(cb);
      return () => void back.delete(cb);
    },
  });
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {
    queue,
    calls,
    running,
    flush,
    most: () => most,
    look: () => queue.getSnapshot(),
    pass: async (ms: number) => {
      now += ms;
      for (const t of timers.splice(0)) {
        if (t.at <= now) t.go();
        else timers.push(t);
      }
      await flush();
    },
    setOnline: async (on: boolean) => {
      online = on;
      if (on) for (const cb of [...back]) cb();
      await flush();
    },
    ok: async (...names: string[]) => {
      for (const n of names) running.get(n)!.ok();
      await flush();
    },
    fail: async (name: string, e?: unknown) => {
      running.get(name)!.fail(e);
      await flush();
    },
  };
}

const job = (name: string, more: Partial<UploadJob> = {}): UploadJob => ({ key: name, name, file: new File(["x"], name), ...more });
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `f${i}`);

describe("upload queue", () => {
  it("sends in order, three at a time, and says when all is there", async () => {
    const q = setup();
    q.queue.want(names(7).map((n) => job(n)));
    await q.flush();
    expect(q.calls).toEqual(["f0", "f1", "f2"]);
    await q.ok("f1");
    expect(q.calls).toEqual(["f0", "f1", "f2", "f3"]);
    expect(q.look()).toMatchObject({ total: 7, done: 1, busy: true });
    let settled = false;
    void q.queue.settled().then(() => (settled = true));
    while (q.running.size) await q.ok([...q.running.keys()][0]!);
    expect([q.most(), settled]).toEqual([3, true]);
    expect(q.look()).toMatchObject({ done: 7, progress: 1, busy: false, failed: [] });
    expect(q.queue.result("f0")?.fileName).toBe("f0");
  });

  it("held files wait, and start once they are let go", async () => {
    const q = setup();
    q.queue.want([job("a", { hold: true }), job("b")]);
    await q.flush();
    expect(q.calls).toEqual(["b"]);
    await q.ok("b");
    expect(q.look()).toMatchObject({ busy: false, done: 1, total: 2 });
    q.queue.want([job("a"), job("b")]);
    await q.flush();
    expect(q.calls).toEqual(["b", "a"]);
  });

  it("makes one picture at a time and lets a file that cannot be made not stop the others", async () => {
    const q = setup();
    let making = 0;
    let most = 0;
    const prepare = (n: string) => async (): Promise<File> => {
      most = Math.max(most, ++making);
      await Promise.resolve();
      making--;
      if (n === "f1") throw new Error("no");
      return new File(["y"], `${n}-ready`);
    };
    q.queue.want(names(4).map((n) => job(n, { prepare: prepare(n) })));
    await q.flush();
    await q.flush();
    expect([most, q.calls]).toEqual([1, ["f0-ready", "f2-ready", "f3-ready"]]);
    expect(q.look().failed).toEqual([{ name: "f1", kind: "prepare" }]);
  });

  it("the same files again upload nothing; a changed one only itself, and its old version never counts", async () => {
    const q = setup();
    q.queue.want([job("a"), job("b")]);
    await q.flush();
    await q.ok("a");
    q.queue.want([job("a"), job("b")]);
    await q.flush();
    expect(q.calls).toEqual(["a", "b"]);
    const old = q.running.get("b")!;
    q.queue.want([job("a"), job("b2")]);
    await q.flush();
    expect([old.signal.aborted, q.calls]).toEqual([true, ["a", "b", "b2"]]);
    old.ok();
    await q.flush();
    expect([q.look().done, q.queue.result("b"), q.queue.result("b2")]).toEqual([1, null, null]);
    await q.ok("b2");
    expect(q.look()).toMatchObject({ total: 2, done: 2 });
    // Back to what was stored before the change.
    q.queue.want([job("a")]);
    q.queue.want([job("a"), job("b2")]);
    await q.flush();
    expect([q.calls.length, q.look().done]).toEqual([3, 2]);
  });

  it("tries again by itself after growing pauses, with a new request each time", async () => {
    const q = setup();
    q.queue.want([job("a")]);
    await q.flush();
    for (const [i, pause] of UPLOAD_PAUSES_MS.slice(0, 3).entries()) {
      await q.fail("a");
      await q.pass(pause - 1);
      expect(q.calls.length).toBe(i + 1);
      await q.pass(1);
      expect(q.calls.length).toBe(i + 2);
    }
    await q.ok("a");
    expect(q.look()).toMatchObject({ done: 1, failed: [] });
  });

  it("gives up after its tries, the rest at once when nothing gets through; «Повторить» takes only those", async () => {
    const q = setup();
    q.queue.want(names(10).map((n) => job(n)));
    await q.flush();
    await q.ok("f0");
    for (let t = 0; t <= UPLOAD_PAUSES_MS.length; t++) {
      for (const n of [...q.running.keys()]) await q.fail(n);
      await q.pass(UPLOAD_PAUSES_MS[t] ?? 0);
    }
    const s = q.look();
    expect([s.busy, s.done, s.failed.length]).toEqual([false, 1, 9]);
    expect(new Set(q.calls).size).toBe(4);
    q.queue.retry();
    await q.flush();
    while (q.running.size) await q.ok(...q.running.keys());
    expect(q.look()).toMatchObject({ done: 10, failed: [], busy: false });
    expect(q.calls.filter((c) => c === "f0").length).toBe(1);
  });

  it("gives up once, though a file got through after the first failures", async () => {
    const q = setup();
    q.queue.want(names(10).map((n) => job(n)));
    await q.flush();
    await q.fail("f1");
    await q.fail("f2");
    await q.ok("f0");
    for (const pause of UPLOAD_PAUSES_MS) {
      for (const n of [...q.running.keys()]) await q.fail(n);
      await q.pass(pause);
    }
    for (const n of [...q.running.keys()]) await q.fail(n);
    expect([q.look().done, q.look().busy, q.look().failed.length]).toEqual([1, false, 9]);
  });

  it("a big file on its way keeps the others waiting, not failed", async () => {
    const q = setup();
    q.queue.want(names(6).map((n) => job(n)));
    await q.flush();
    q.running.get("f0")!.part(0.3);
    for (const pause of [...UPLOAD_PAUSES_MS, 0]) {
      for (const n of [...q.running.keys()].filter((x) => x !== "f0")) await q.fail(n);
      await q.pass(pause);
    }
    expect([q.look().failed.map((f) => f.name), q.look().busy]).toEqual([["f1", "f2"], true]);
    expect([...q.running.keys()]).toEqual(["f0", "f3", "f4"]);
  });

  it("one bad file does not stop files that do get through", async () => {
    const q = setup();
    q.queue.want(names(12).map((n) => job(n)));
    await q.flush();
    for (let t = 0; t <= UPLOAD_PAUSES_MS.length; t++) {
      await q.fail("f0");
      await q.ok([...q.running.keys()][0]!);
      await q.pass(UPLOAD_PAUSES_MS[t] ?? 0);
    }
    expect(q.look()).toMatchObject({ failed: [{ name: "f0", kind: "retry" }], busy: true });
  });

  it("offline costs no tries and goes on with the connection", async () => {
    const q = setup();
    q.queue.want([job("a")]);
    await q.flush();
    await q.setOnline(false);
    await q.fail("a");
    expect(q.look().waiting).toEqual({ why: "offline" });
    await q.pass(600_000);
    expect(q.calls.length).toBe(1);
    await q.setOnline(true);
    expect([q.calls.length, q.look().waiting]).toEqual([2, null]);
    await q.ok("a");
    expect(q.look().done).toBe(1);
  });

  it("too many uploads: everything waits as long as the server asked", async () => {
    const q = setup();
    q.queue.want(names(5).map((n) => job(n)));
    await q.flush();
    await q.fail("f0", new UploadFailure("limited", 30_000));
    await q.ok("f1", "f2");
    await q.pass(29_999);
    expect([q.calls.length, q.look().waiting]).toEqual([3, { why: "limit", until: 30_000 }]);
    await q.pass(1);
    expect([q.calls.length, q.look().waiting]).toEqual([6, null]);
  });

  it("a file that is too large is not tried again", async () => {
    const q = setup();
    q.queue.want([job("a"), job("b")]);
    await q.flush();
    await q.fail("a", new UploadFailure("tooLarge"));
    await q.ok("b");
    await q.pass(60_000);
    expect(q.look()).toMatchObject({ busy: false, done: 1, failed: [{ name: "a", kind: "tooLarge" }] });
    expect(q.calls.length).toBe(2);
  });

  it("stops everything when the form goes, a waiting one too", async () => {
    const q = setup();
    q.queue.want(names(5).map((n) => job(n)));
    await q.flush();
    await q.fail("f0");
    const signals = [...q.running.values()].map((r) => r.signal.aborted);
    const left = [...q.running.values()];
    q.queue.dispose();
    await q.pass(60_000);
    expect([signals, left.map((r) => r.signal.aborted), q.calls.length]).toEqual([[false, false], [true, true], 3]);
    expect(q.look()).toMatchObject({ total: 0, busy: false });
  });

  it("shows the part of a big file that is there", async () => {
    const q = setup();
    q.queue.want([job("a"), job("b")]);
    await q.flush();
    q.running.get("a")!.part(0.5);
    expect(q.look()).toMatchObject({ done: 0, progress: 0.25 });
  });
});
