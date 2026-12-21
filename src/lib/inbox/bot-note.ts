/*
 * The n8n Gorgias bot leaves an internal note "AI SUGGESTED REPLY" on new tickets: the reply in the
 * customer's language and in English, DAMAGE TRIAGE, KNOWLEDGE BASE and an AGENT NOTE for the colleague.
 * The inbox shows it as a ready draft instead of asking Claude again. Headings are read loosely (case,
 * emoji, colons, markdown), so a small change in the bot's format doesn't break this.
 */

export const BOT_MARKER = /AI\s+SUGGESTED\s+REPLY/i;

export type BotSection = { title: string; text: string; kind: "reply" | "english" | "triage" | "kb" | "agent" | "other" };
export type BotNote = { reply: string | null; english: string | null; sections: BotSection[] };

export const isBotNote = (body: string) => BOT_MARKER.test(body.slice(0, 600));

/** "DAMAGE TRIAGE: moderate": a heading with its text on the same line. */
function splitInline(line: string): { title: string; rest: string } | null {
  const m = line.match(/^\s*[*_#\p{Extended_Pictographic}\uFE0F\s]*([\p{Lu}][\p{Lu}\s&/()-]{3,40}?)\s*[*_]*:\s*[*_]*\s*(\S.*)$/u);
  if (!m) return null;
  const title = headingOf(m[1]);
  return title ? { title, rest: m[2] } : null;
}

/** A line that is only a heading: mostly capital letters, short, maybe with emoji / ** / # / ── / a trailing colon. */
function headingOf(line: string): string | null {
  const t = line
    .replace(/[*_#=─—–\-|>[\]]+/g, " ")
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/:$/, "")
    .trim();
  if (t.length < 4 || t.length > 70) return null;
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters.length < 4) return null;
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  // "REPLY (Greek)" / "ENGLISH (for the team)": the part before the bracket is in capitals.
  const head = t.split("(")[0].replace(/[^\p{L}]/gu, "");
  const headUpper = head.length >= 4 && head === head.toUpperCase();
  return upper / letters.length > 0.85 || headUpper ? t : null;
}

function kindOf(title: string): BotSection["kind"] {
  const t = title.toUpperCase();
  if (/ENGLISH|\bEN\b|TRANSLATION/.test(t)) return "english";
  if (/DAMAGE|TRIAGE/.test(t)) return "triage";
  if (/KNOWLEDGE|\bKB\b/.test(t)) return "kb";
  if (/AGENT\s*NOTE|NOTE FOR|FOR THE (AGENT|TEAM)|INTERNAL/.test(t)) return "agent";
  if (/REPLY|ANSWER|RESPONSE|CUSTOMER/.test(t)) return "reply";
  return "other";
}

export function parseBotNote(body: string): BotNote | null {
  if (!isBotNote(body)) return null;
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const sections: BotSection[] = [];
  let cur: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const inline = headingOf(line) ? null : splitInline(line);
    const h = headingOf(line) ?? inline?.title ?? null;
    if (h) {
      if (cur) sections.push({ title: cur.title, text: cur.lines.join("\n").trim(), kind: kindOf(cur.title) });
      cur = { title: h, lines: inline ? [inline.rest] : [] };
    } else (cur ??= { title: "", lines: [] }).lines.push(line);
  }
  if (cur) sections.push({ title: cur.title, text: cur.lines.join("\n").trim(), kind: kindOf(cur.title) });
  const filled = sections.filter((s) => s.text);
  // The reply: a "REPLY" section, else the first text right under the "AI SUGGESTED REPLY" heading.
  const reply =
    filled.find((s) => s.kind === "reply" && !BOT_MARKER.test(s.title) && !/ENGLISH/i.test(s.title)) ??
    filled.find((s) => BOT_MARKER.test(s.title)) ??
    filled.find((s) => s.kind === "other") ??
    null;
  const english = filled.find((s) => s.kind === "english") ?? null;
  return { reply: reply?.text ?? null, english: english?.text ?? null, sections: filled };
}
