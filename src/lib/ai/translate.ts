import "server-only";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { getAi, logUsage } from "./client";

/** Languages the team reads: messages in these are left as they are. */
export const NO_TRANSLATE = ["bg", "en"];
const BATCH = 10;
const MAX_CHARS = 8000;

const SYSTEM = `You translate customer messages for the support team of a group of online clothing stores in Central and Eastern Europe. The team reads Bulgarian.

For each message:
1. Detect the language the customer wrote in, as an ISO 639-1 code (e.g. "sk", "hr", "hu", "cs", "pl", "it", "ro", "el", "de").
2. If it is Bulgarian ("bg") or English ("en"), return translation null.
3. Otherwise translate it into natural, fluent Bulgarian, keeping the customer's tone. Keep order numbers, names, addresses, tracking numbers, emails, links, prices and dates exactly as written. Keep the line breaks.
4. If the message quotes an earlier email (a block starting like "On … wrote:", "Dňa … napísal:", "Il giorno … ha scritto:" or lines starting with ">"), translate only the customer's new text above it and leave the quoted part out.

Return the translation only, with no notes or explanations.`;

const Result = z.object({
  messages: z.array(
    z.object({
      index: z.number().int(),
      language: z.string(),
      translation: z.string().nullable(),
    }),
  ),
});

/** Cyrillic text without Russian/Ukrainian/Serbian-only letters is Bulgarian: no need to ask Claude. */
function obviousLang(text: string): string | null {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (!letters) return "und";
  const cyr = (letters.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  if (cyr / letters.length > 0.6 && !/[ыэёїєґђћџљњј]/i.test(text)) return "bg";
  return null;
}

const running = new Set<string>();

/**
 * Detects the language of the customer's messages in a conversation and stores Bulgarian
 * translations of the foreign ones. Each message is checked once.
 */
export async function translateConversation(conversationId: string) {
  if (running.has(conversationId)) return { translated: 0, pending: true };
  running.add(conversationId);
  try {
    const todo = await db
      .select({ id: messages.id, body: messages.body })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.kind, "inbound"), isNull(messages.lang), ne(messages.body, "")))
      .orderBy(asc(messages.createdAt));
    if (!todo.length) return { translated: 0 };

    // Mark the obvious ones without a call.
    const ask: typeof todo = [];
    for (const m of todo) {
      const lang = obviousLang(m.body);
      if (lang) await db.update(messages).set({ lang }).where(eq(messages.id, m.id));
      else ask.push(m);
    }
    if (!ask.length) return { translated: 0 };

    const ai = await getAi();
    if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");

    let translated = 0;
    for (let i = 0; i < ask.length; i += BATCH) {
      const chunk = ask.slice(i, i + BATCH);
      const res = await ai.client.messages.parse({
        model: ai.fastModel,
        max_tokens: 16000,
        output_config: { effort: "low", format: zodOutputFormat(Result) },
        system: SYSTEM,
        messages: [
          {
            role: "user",
            content: chunk.map((m, idx) => `<message index="${idx}">\n${m.body.slice(0, MAX_CHARS)}\n</message>`).join("\n\n"),
          },
        ],
      });
      logUsage("translate", res);
      if (res.stop_reason === "refusal") throw new Error("Claude отказа превода на това съобщение.");
      const out = res.parsed_output;
      if (!out) throw new Error("Claude не върна превод. Опитай пак.");
      for (const r of out.messages) {
        const m = chunk[r.index];
        if (!m) continue;
        const lang = r.language.toLowerCase().slice(0, 8);
        const translation = NO_TRANSLATE.includes(lang) ? null : r.translation?.trim() || null;
        await db.update(messages).set({ lang, translation }).where(eq(messages.id, m.id));
        if (translation) translated++;
      }
    }
    return { translated };
  } finally {
    running.delete(conversationId);
  }
}

const REPLY_SYSTEM = `You translate replies written by the support team of a group of online clothing stores into the customer's language.

Translate the Bulgarian (or mixed) draft into natural, polite, fluent customer-service language as a native speaker would write it, keeping the meaning, tone and line breaks. Keep order numbers, names, addresses, tracking numbers, links, emails, prices and dates exactly as written. Use the formal "you" where that is the norm for customer service in the target language.

Return only the translated reply, with no notes, quotes or explanations.`;

/** Translates an agent's draft reply into the given language (ISO 639-1). */
export async function translateReply(text: string, lang: string) {
  const ai = await getAi();
  if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
  const name = new Intl.DisplayNames(["en"], { type: "language" }).of(lang) ?? lang;
  const res = await ai.client.messages.create({
    model: ai.model,
    max_tokens: 16000,
    output_config: { effort: "low" },
    system: REPLY_SYSTEM,
    messages: [{ role: "user", content: `Target language: ${name} (${lang})\n\n<draft>\n${text}\n</draft>` }],
  });
  logUsage("reply_translate", res);
  if (res.stop_reason === "refusal") throw new Error("Claude отказа превода.");
  const out = res.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!out) throw new Error("Claude не върна превод. Опитай пак.");
  return out;
}
