import "server-only";
import sharp from "sharp";
import type Anthropic from "@anthropic-ai/sdk";
import { signedFileUrl } from "@/lib/gorgias/files";

/** How many of the customer's latest images Claude sees, and their longest side (Claude's own sweet spot). */
const MAX_IMAGES = 4;
const MAX_SIDE = 1568;
const MAX_BYTES = 15 * 1024 * 1024;

type Msg = { id: string; kind: string; createdAt: Date; attachments: { name: string; url: string; type?: string }[] };
export type CaseImage = { label: string; block: Anthropic.ImageBlockParam };

const isImage = (a: { name: string; url: string; type?: string }) =>
  (a.type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|avif)(\?|$)/i.test(a.name || a.url);

const cache = new Map<string, string>();

/** One attachment as a small JPEG in base64 (fetched through a fresh signed link for Gorgias' private files). */
async function load(messageId: string, index: number) {
  const key = `${messageId}:${index}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = await signedFileUrl(messageId, index);
  if (!url) return null;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) return null;
  const jpeg = await sharp(buf, { animated: false })
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  const data = jpeg.toString("base64");
  cache.set(key, data);
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  return data;
}

/**
 * The latest images the customer sent in a conversation (screenshots, product photos, damaged items),
 * ready to put in a Claude message. Images that can't be read are skipped.
 */
export async function customerImages(msgs: Msg[], max = MAX_IMAGES): Promise<CaseImage[]> {
  const found: { m: Msg; index: number }[] = [];
  for (const m of [...msgs].reverse()) {
    if (m.kind !== "inbound") continue;
    m.attachments.forEach((a, index) => isImage(a) && found.push({ m, index }));
    if (found.length >= max) break;
  }
  const picked = found.slice(0, max).reverse();
  const loaded = await Promise.all(
    picked.map(async ({ m, index }): Promise<CaseImage | null> => {
      const data = await load(m.id, index).catch((e) => {
        console.warn("[ai:images] skipped", m.id, index, e instanceof Error ? e.message : e);
        return null;
      });
      if (!data) return null;
      const at = m.createdAt.toISOString().slice(0, 16).replace("T", " ");
      return {
        label: `Image the customer sent at ${at}:`,
        block: { type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
      };
    }),
  );
  return loaded.filter((x): x is CaseImage => !!x);
}

/** Content blocks: each image with its label before it. */
export const imageBlocks = (images: CaseImage[]): Anthropic.ContentBlockParam[] =>
  images.flatMap((i) => [{ type: "text" as const, text: i.label }, i.block]);
