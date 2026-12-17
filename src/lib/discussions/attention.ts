/**
 * «Someone is actually looking at this chat» for read receipts.
 *
 * A visible tab is not enough (a wall monitor, a tab left open behind other
 * windows). A load may mark messages as seen only when the window has focus
 * AND there was real input — pointer, keyboard, wheel, scroll, touch — within
 * the last {@link ATTENTION_WINDOW_MS}. On a phone a tap / scroll is the input.
 */

export const ATTENTION_WINDOW_MS = 90_000;

export function isAttending(input: {
  visible: boolean;
  focused: boolean;
  /** Epoch ms of the last input (null = none since the page loaded). */
  lastInputAt: number | null;
  now: number;
  windowMs?: number;
}): boolean {
  const windowMs = input.windowMs ?? ATTENTION_WINDOW_MS;
  if (!input.visible || !input.focused || input.lastInputAt === null) return false;
  return input.now - input.lastInputAt <= windowMs;
}

const INPUT_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

let lastInputAt: number | null = null;
let installed = false;
const listeners = new Set<() => void>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

function onInput() {
  lastInputAt = Date.now();
  // Listeners (e.g. «you came back — mark it seen now») at most every 2 s.
  if (notifyTimer || listeners.size === 0) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
  }, 2000);
  for (const fn of listeners) fn();
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  for (const ev of INPUT_EVENTS) window.addEventListener(ev, onInput, { capture: true, passive: true });
}

/** Browser: is the reader looking now? (installs the input listeners on first use). */
export function readerIsAttending(now: number = Date.now()): boolean {
  if (typeof document === "undefined") return false;
  install();
  return isAttending({
    visible: document.visibilityState === "visible",
    focused: document.hasFocus(),
    lastInputAt,
    now,
  });
}

/** Called (throttled) on input; returns the unsubscribe. */
export function onReaderInput(fn: () => void): () => void {
  install();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Start listening as soon as any page that polls loads (imported by useIdlePolling),
// so the click that opened a chat already counts.
install();

/**
 * Query of a client-chat load: `&seen=1&through=<newest message on screen>`
 * while someone is looking (before the first answer: `seen=1` alone, the
 * server caps it by what it returns), else `&seen=0` (nothing is read).
 */
export function chatSeenQuery(attending: boolean, shown: readonly { createdAt: string | Date }[]): string {
  if (!attending) return "&seen=0";
  const last = shown[shown.length - 1];
  if (!last) return "&seen=1";
  const iso = typeof last.createdAt === "string" ? last.createdAt : last.createdAt.toISOString();
  return `&seen=1&through=${encodeURIComponent(iso)}`;
}
