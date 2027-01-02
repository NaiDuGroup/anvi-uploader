/**
 * Background upload of the walk-in form: the files go up while the customer
 * fills in the phone. The form says what it needs now (`want`), the queue sends
 * what is not there yet, a few at a time, tries again after a failure and keeps
 * the keys of what is stored. A file is known by the picked file and what is
 * made of it (`UploadJob.key`), so a change uploads only what really changed
 * and an answer for an old version is never used. No browser calls of its own:
 * everything comes in `UploadQueueDeps`.
 */

export interface UploadJob {
  /** Same key = same bytes in storage. */
  key: string;
  /** Shown when it could not be loaded. */
  name: string;
  file: File;
  /** Makes the file that is sent (a framed photo); without it the picked one goes. */
  prepare?: () => Promise<File>;
  /** Not to be started yet: the customer may still change it. */
  hold?: boolean;
}

export interface StoredUpload {
  fileName: string;
  fileUrl: string;
}

/** «retry»: network, server or an expired link; «limited»: too many uploads for now; the rest does not help to repeat. */
export type UploadFailureKind = "retry" | "limited" | "tooLarge" | "refused" | "prepare";

export class UploadFailure extends Error {
  constructor(
    public readonly kind: UploadFailureKind,
    /** «limited»: how long the server asked to wait. */
    public readonly retryAfterMs: number = 0,
  ) {
    super(kind);
  }
}

export interface UploadQueueDeps {
  upload: (file: File, opts: { signal: AbortSignal; onProgress: (part: number) => void }) => Promise<StoredUpload>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  online: () => boolean;
  /** Calls back once the browser is online again; returns the way to stop listening. */
  whenOnline: (cb: () => void) => () => void;
  concurrency?: number;
  /** Pauses before the 2nd, 3rd … try. */
  pausesMs?: readonly number[];
}

export interface UploadSnapshot {
  total: number;
  done: number;
  /** 0–1, with the parts of files on their way. */
  progress: number;
  failed: readonly { name: string; kind: UploadFailureKind }[];
  /** Something is being sent or will be without the customer doing anything. */
  busy: boolean;
  /** Why nothing moves: no connection, or the server asked to wait until `until`. */
  waiting: { why: "offline" } | { why: "limit"; until: number } | null;
}

export const UPLOADS_AT_ONCE = 3;
export const UPLOAD_PAUSES_MS: readonly number[] = [1_000, 3_000, 8_000, 20_000];

interface Entry {
  job: UploadJob;
  state: "waiting" | "active" | "done" | "failed";
  /** Of the file being sent, 0–1. */
  part: number;
  offline: boolean;
  failure?: UploadFailureKind;
  stored?: StoredUpload;
  abort?: AbortController;
}

/** `signal.throwIfAborted` is missing in older phones. */
function stopIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new UploadFailure("retry");
}

const EMPTY: UploadSnapshot = { total: 0, done: 0, progress: 0, failed: [], busy: false, waiting: null };

export class UploadQueue {
  private entries = new Map<string, Entry>();
  private wanted = new Set<string>();
  /** Kept after the form stops needing them: back to an earlier size is not a new upload. */
  private stored = new Map<string, StoredUpload>();
  private active = 0;
  private uploads = 0;
  private pausedUntil = 0;
  private preparing: Promise<unknown> = Promise.resolve();
  private snapshot: UploadSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private waiters: (() => void)[] = [];

  constructor(private readonly deps: UploadQueueDeps) {}

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = (): UploadSnapshot => this.snapshot;

  /** Everything the order needs now; what is not in the list is stopped. */
  want(jobs: readonly UploadJob[]): void {
    this.wanted = new Set(jobs.map((j) => j.key));
    for (const [key, e] of this.entries) {
      if (this.wanted.has(key)) continue;
      this.entries.delete(key);
      e.abort?.abort();
    }
    for (const job of jobs) {
      const e = this.entries.get(job.key);
      if (e) {
        e.job = job;
        continue;
      }
      const stored = this.stored.get(job.key);
      this.entries.set(job.key, { job, state: stored ? "done" : "waiting", part: 0, offline: false, stored });
    }
    this.changed();
  }

  /** The failed ones again, with all their tries. */
  retry(): void {
    for (const e of this.entries.values()) {
      if (e.state !== "failed") continue;
      e.state = "waiting";
      e.failure = undefined;
    }
    this.changed();
  }

  /** Waits until nothing is on its way: every file is stored or failed. */
  settled(): Promise<void> {
    return this.snapshot.busy ? new Promise((resolve) => this.waiters.push(resolve)) : Promise.resolve();
  }

  /** Where the file is stored; null while it is not. */
  result(key: string): StoredUpload | null {
    return this.entries.get(key)?.stored ?? null;
  }

  /** The form is gone. */
  dispose(): void {
    this.want([]);
  }

  private changed(): void {
    this.pump();
    const next = this.look();
    if (JSON.stringify(next) !== JSON.stringify(this.snapshot)) {
      this.snapshot = next;
      for (const cb of [...this.listeners]) cb();
    }
    if (!next.busy) for (const done of this.waiters.splice(0)) done();
  }

  private look(): UploadSnapshot {
    const all = [...this.entries.values()];
    const done: number = all.filter((e) => e.state === "done").length;
    const active = all.filter((e) => e.state === "active");
    const busy: boolean = active.length > 0 || all.some((e) => e.state === "waiting" && !e.job.hold);
    return {
      total: all.length,
      done,
      progress: all.length ? Math.round(((done + active.reduce((n, e) => n + e.part, 0)) / all.length) * 1000) / 1000 : 0,
      failed: all.flatMap((e) => (e.failure ? [{ name: e.job.name, kind: e.failure }] : [])),
      busy,
      waiting: !busy
        ? null
        : active.length > 0 && active.every((e) => e.offline)
          ? { why: "offline" }
          : this.pausedUntil > this.deps.now()
            ? { why: "limit", until: this.pausedUntil }
            : null,
    };
  }

  private pump(): void {
    for (const e of this.entries.values()) {
      if (this.active >= (this.deps.concurrency ?? UPLOADS_AT_ONCE)) return;
      if (e.state === "waiting" && !e.job.hold) void this.send(e);
    }
  }

  /** One file from making it to its key in storage; it keeps its place among the three while it waits to be tried again. */
  private async send(e: Entry): Promise<void> {
    const abort = new AbortController();
    const { signal } = abort;
    Object.assign(e, { state: "active", abort, part: 0, offline: false });
    this.active++;
    try {
      const file: File = e.job.prepare ? await this.prepared(e.job.prepare, signal) : e.job.file;
      const stored = await this.sent(e, file, signal);
      if (signal.aborted) return;
      this.uploads++;
      this.stored.set(e.job.key, stored);
      Object.assign(e, { state: "done", stored });
    } catch (err) {
      if (signal.aborted) return;
      Object.assign(e, { state: "failed", failure: err instanceof UploadFailure ? err.kind : "retry" });
    } finally {
      this.active--;
      e.abort = undefined;
      this.changed();
    }
  }

  /** Full-size pictures are made one at a time: a phone has no memory for more. */
  private prepared(prepare: () => Promise<File>, signal: AbortSignal): Promise<File> {
    const run = this.preparing.then(async () => {
      stopIfAborted(signal);
      try {
        return await prepare();
      } catch {
        throw new UploadFailure("prepare");
      }
    });
    this.preparing = run.catch(() => undefined);
    return run;
  }

  private async sent(e: Entry, file: File, signal: AbortSignal): Promise<StoredUpload> {
    const pauses = this.deps.pausesMs ?? UPLOAD_PAUSES_MS;
    /** Files stored by the time of this file's previous failure. */
    let storedBefore = -1;
    for (let tries = 0; ; ) {
      await this.limitOver(signal);
      try {
        return await this.deps.upload(file, {
          signal,
          onProgress: (part) => {
            if (signal.aborted) return;
            e.part = part;
            this.changed();
          },
        });
      } catch (err) {
        stopIfAborted(signal);
        const failure: UploadFailure = err instanceof UploadFailure ? err : new UploadFailure("retry");
        if (failure.kind !== "retry" && failure.kind !== "limited") throw failure;
        e.part = 0;
        if (failure.kind === "retry" && !this.deps.online()) {
          // Costs no try: it goes on when the connection is back.
          await this.onlineAgain(e, signal);
          continue;
        }
        const pause: number | undefined = pauses[tries++];
        if (pause === undefined) {
          // Nothing got through during the longest pause and nothing is moving: the rest would only make the customer wait as long again.
          const moving: boolean = [...this.entries.values()].some((x) => x.state === "active" && x.part > 0);
          if (this.uploads === storedBefore && !moving) this.failWaiting(failure.kind);
          throw failure;
        }
        storedBefore = this.uploads;
        if (failure.kind === "limited") this.pausedUntil = Math.max(this.pausedUntil, this.deps.now() + Math.max(failure.retryAfterMs, pause));
        this.changed();
        if (failure.kind === "retry") await this.deps.sleep(pause, signal);
      }
    }
  }

  private async limitOver(signal: AbortSignal): Promise<void> {
    stopIfAborted(signal);
    if (this.pausedUntil <= this.deps.now()) return;
    while (this.pausedUntil > this.deps.now() && !signal.aborted) await this.deps.sleep(this.pausedUntil - this.deps.now(), signal);
    stopIfAborted(signal);
    this.changed();
  }

  private async onlineAgain(e: Entry, signal: AbortSignal): Promise<void> {
    e.offline = true;
    this.changed();
    await new Promise<void>((resolve) => {
      const go = (): void => {
        stop();
        signal.removeEventListener("abort", go);
        resolve();
      };
      const stop = this.deps.whenOnline(go);
      signal.addEventListener("abort", go);
    });
    e.offline = false;
    stopIfAborted(signal);
    this.changed();
  }

  private failWaiting(kind: UploadFailureKind): void {
    for (const e of this.entries.values()) {
      if (e.state === "waiting" && !e.job.hold) Object.assign(e, { state: "failed", failure: kind });
    }
  }
}
