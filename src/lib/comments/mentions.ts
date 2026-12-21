/**
 * «@Имя» mentions in the staff-internal order thread (pure helpers, no DB).
 *
 * The message text keeps plain `@Имя` (what people typed and read). The
 * composer sends the picked user ids beside the text; the server keeps only
 * ids of real staff whose `@Имя` is still in the text, so a mention removed
 * while editing disappears with its row. `@цех` mentions every workshop user.
 *
 * Rendering never builds HTML: {@link splitMentionSegments} returns plain
 * segments that React renders as text nodes / chips.
 */

/** Staff roles that can read this thread, so the only ones that can be mentioned. */
export const MENTIONABLE_ROLES = ["admin", "superadmin", "workshop"] as const;

/**
 * Group token that mentions every workshop user. The same «@цех» in every
 * language, so it can never collide with a person's name.
 */
export const WORKSHOP_GROUP_TOKENS = ["цех"] as const;

export type MentionCandidate = {
  id: string;
  /** Shown name: `displayName ?? name`. */
  name: string;
  role: string;
};

export function isMentionableRole(role: string): boolean {
  return (MENTIONABLE_ROLES as readonly string[]).includes(role);
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}_]/u;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Positions of `@name` in `text`, as a whole word: the `@` starts the text or
 * follows a non-letter (so `a@b.md` is not a mention) and the name is not
 * followed by another letter (`@Анна` does not match inside `@Аннаиван`).
 * Case-insensitive.
 */
function findMention(text: string, name: string, from = 0): number {
  const n = name.trim();
  if (!n) return -1;
  const re = new RegExp(`@${escapeRegExp(n)}`, "giu");
  re.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = m.index > 0 ? text[m.index - 1] : "";
    const after = text[m.index + m[0].length] ?? "";
    if ((!before || !LETTER_OR_DIGIT.test(before)) && (!after || !LETTER_OR_DIGIT.test(after))) {
      return m.index;
    }
  }
  return -1;
}

export function textMentionsName(text: string, name: string): boolean {
  return findMention(text, name) >= 0;
}

export function textMentionsWorkshop(text: string): boolean {
  return WORKSHOP_GROUP_TOKENS.some((tok) => textMentionsName(text, tok));
}

/**
 * Who gets a mention row for this message.
 *
 * - `requestedIds`: ids the composer picked; kept only when the user is
 *   mentionable staff and their `@Имя` is still in the text;
 * - `@цех`: every workshop user;
 * - `replyToUserId`: the author of the answered message (no `@` needed);
 * - the message author never mentions themself.
 */
export function resolveMentionUserIds(input: {
  text: string;
  requestedIds: readonly string[];
  staff: readonly MentionCandidate[];
  authorId: string;
  replyToUserId?: string | null;
}): string[] {
  const byId = new Map(
    input.staff.filter((s) => isMentionableRole(s.role)).map((s) => [s.id, s]),
  );
  const named = mentionedNamesIn(input.text, [...byId.values()].map((s) => s.name));
  const out = new Set<string>();
  for (const id of input.requestedIds) {
    const s = byId.get(id);
    if (s && named.has(s.name.trim().toLocaleLowerCase())) out.add(id);
  }
  if (textMentionsWorkshop(input.text)) {
    for (const s of byId.values()) if (s.role === "workshop") out.add(s.id);
  }
  if (input.replyToUserId && byId.has(input.replyToUserId)) out.add(input.replyToUserId);
  out.delete(input.authorId);
  return [...out].sort();
}

/**
 * Names (lower-case) actually mentioned in the text, read the way the chips
 * are drawn: longest name first, each «@…» used once — so «@Анна Петрова»
 * mentions «Анна Петрова» only, not also «Анна».
 */
export function mentionedNamesIn(text: string, names: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const seg of splitMentionSegments(text, names)) {
    if (seg.kind === "mention") out.add(seg.value.slice(1).trim().toLocaleLowerCase());
  }
  return out;
}

/** Ids of candidates whose «@Имя» is in the text (same reading as {@link mentionedNamesIn}). */
export function mentionedIdsIn<T extends { id: string; name: string }>(text: string, candidates: readonly T[]): string[] {
  const named = mentionedNamesIn(text, candidates.map((c) => c.name));
  return candidates.filter((c) => named.has(c.name.trim().toLocaleLowerCase())).map((c) => c.id);
}

export type MentionSegment = { kind: "text"; value: string } | { kind: "mention"; value: string };

/**
 * Splits `text` into plain text and `@name` chips for the given names (plus
 * the `@цех` group tokens). Longest name wins when names overlap
 * («Анна» vs «Анна Петрова»).
 */
export function splitMentionSegments(text: string, names: readonly string[]): MentionSegment[] {
  const all = [...new Set([...names.map((n) => n.trim()).filter(Boolean), ...WORKSHOP_GROUP_TOKENS])];
  all.sort((a, b) => b.length - a.length);
  const out: MentionSegment[] = [];
  let pos = 0;
  let plainStart = 0;
  while (pos < text.length) {
    const at = text.indexOf("@", pos);
    if (at < 0) break;
    let matched: string | null = null;
    for (const n of all) {
      if (findMention(text, n, at) === at) {
        matched = text.slice(at, at + 1 + n.length);
        break;
      }
    }
    if (matched) {
      if (at > plainStart) out.push({ kind: "text", value: text.slice(plainStart, at) });
      out.push({ kind: "mention", value: matched });
      pos = at + matched.length;
      plainStart = pos;
    } else {
      pos = at + 1;
    }
  }
  if (plainStart < text.length) out.push({ kind: "text", value: text.slice(plainStart) });
  return out;
}

/**
 * The `@query` the caret is in (composer autocomplete), or null. The `@` must
 * start the text or follow whitespace / an opening bracket; the query may hold
 * one space («@Анна П») but no line break, at most 30 characters.
 */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const upto = text.slice(0, caret);
  const at = upto.lastIndexOf("@");
  if (at < 0) return null;
  const before = at > 0 ? upto[at - 1] : "";
  if (before && !/[\s(«"']/u.test(before)) return null;
  const query = upto.slice(at + 1);
  if (query.length > 30 || /[\n\r]/.test(query)) return null;
  if ((query.match(/ /g) ?? []).length > 1 || query.startsWith(" ")) return null;
  return { start: at, query };
}

/** Candidates whose name has a word starting with `query` (case-insensitive). */
export function filterMentionCandidates<T extends { name: string }>(
  candidates: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return candidates.slice(0, limit);
  return candidates
    .filter((c) => {
      const name = c.name.toLocaleLowerCase();
      return name.startsWith(q) || name.split(/\s+/).some((w) => w.startsWith(q));
    })
    .slice(0, limit);
}

/** Replace `text[start, caret)` (the `@query`) with `@name ` and return the new text + caret. */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const insert = `@${name} `;
  const rest = text.slice(caret).replace(/^ /, "");
  return { text: text.slice(0, start) + insert + rest, caret: start + insert.length };
}

/** «+ отметить»: an «@» at the caret (with a space before it when it would stick to a word). */
export function openMentionAt(text: string, caret: number): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const insert = before && !/[\s(«"']$/u.test(before) ? " @" : "@";
  return { text: before + insert + text.slice(caret), caret: caret + insert.length };
}

/** First ~80 characters of a message for the reply quote. */
export function replySnippet(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/**
 * «@слово» as a handle: the «@» starts the text or follows a space / an
 * opening bracket or quote, and a letter follows it. Not an e-mail
 * («ivan@mail.md»), not «5 лей @ штука», not «10%@всем».
 */
const HANDLE_RE = /(?:^|[\s(«"'„“])@\p{L}/u;

/**
 * «Чат с клиентом» guard: does this text look like an internal note? Yes when
 * it starts with «@» or contains any «@слово» handle — a staff name in any
 * case ending («@Ивана»), Latin («@ivan»), «@цеху», «@workshop», «@atelier».
 * Clients do not use handles, so the panel asks before such a text goes to
 * the client; `staffNames` is kept for callers and future fine-tuning.
 */
export function looksLikeInternalNote(text: string, staffNames: readonly string[] = []): boolean {
  void staffNames;
  const t = text.trim();
  if (!t) return false;
  if (t.startsWith("@")) return true;
  return HANDLE_RE.test(t);
}
