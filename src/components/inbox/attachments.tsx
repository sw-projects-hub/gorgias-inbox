"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, Maximize2, Music, Play, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface Attachment {
  name: string;
  url: string;
  size?: number;
  /** MIME type from Gorgias; older rows only have the file name. */
  type?: string;
}

type Kind = "image" | "video" | "audio" | "file";

const EXT: Record<string, Kind> = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", heic: "image", heif: "image", bmp: "image", avif: "image",
  mp4: "video", mov: "video", webm: "video", m4v: "video", "3gp": "video",
  mp3: "audio", m4a: "audio", ogg: "audio", wav: "audio", aac: "audio", opus: "audio",
};

function kindOf(a: Attachment): Kind {
  const t = a.type?.toLowerCase() ?? "";
  if (t.startsWith("image/")) return "image";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  const path = (() => {
    try {
      return new URL(a.url).pathname;
    } catch {
      return "";
    }
  })();
  const ext = (a.name.split(".").pop() || path.split(".").pop() || "").toLowerCase();
  return EXT[ext] ?? "file";
}

const sizeLabel = (b?: number) =>
  !b ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`;

/** Photos as a gallery (click to enlarge), videos and audio with players, other files as download cards. */
export function Attachments({ items, align = "start", compact }: { items: Attachment[]; align?: "start" | "end"; compact?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!items.length) return null;
  const withKind = items.map((a) => ({ ...a, kind: kindOf(a) }));
  const images = withKind.filter((a) => a.kind === "image");
  const media = withKind.filter((a) => a.kind === "video" || a.kind === "audio");
  const files = withKind.filter((a) => a.kind === "file");
  const thumb = compact ? "size-36" : images.length === 1 ? "max-h-72 max-w-80" : "size-32";

  return (
    <div className={cn("flex flex-col gap-2", align === "end" ? "items-end" : "items-start")}>
      {images.length > 0 && (
        <div className={cn("flex flex-wrap gap-1.5", align === "end" && "justify-end")}>
          {images.map((a, i) => (
            <ImageThumb key={a.url} a={a} className={thumb} natural={images.length === 1 && !compact} onOpen={() => setOpen(i)} />
          ))}
        </div>
      )}

      {media.map((a) => (a.kind === "video" ? <VideoItem key={a.url} a={a} /> : <AudioItem key={a.url} a={a} />))}

      {files.length > 0 && (
        <div className={cn("flex flex-wrap gap-1.5", align === "end" && "justify-end")}>
          {files.map((a) => (
            <FileCard key={a.url} a={a} />
          ))}
        </div>
      )}

      <Lightbox images={images} index={open} onIndex={setOpen} />
    </div>
  );
}

function ImageThumb({ a, className, natural, onOpen }: { a: Attachment; className: string; natural: boolean; onOpen: () => void }) {
  const img = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return <FileCard a={a} note="Снимката не е достъпна" />;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative overflow-hidden rounded-xl border bg-muted/40 transition hover:brightness-95 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none"
      title={a.name}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- remote files from Gorgias, any size */}
      <img
        src={a.url}
        alt={a.name}
        ref={img}
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn("block min-h-20 min-w-20 object-cover", natural && "h-auto w-auto", className)}
      />
    </button>
  );
}

/** A media element can fail before React hydrates and attaches onError; check once mounted too. */
function useMediaFailed<T extends HTMLMediaElement>() {
  const ref = useRef<T>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (ref.current?.error) setFailed(true);
  }, []);
  return { ref, failed, onError: () => setFailed(true) };
}

function VideoItem({ a }: { a: Attachment }) {
  const { ref, failed, onError } = useMediaFailed<HTMLVideoElement>();
  const [big, setBig] = useState(false);
  // Gorgias sends expired/oversized files to a placeholder; some phone formats (HEVC .mov) don't play in every browser.
  if (failed) return <FileCard a={a} note="Клипът не може да се пусне тук · свали го" />;
  return (
    <div className="overflow-hidden rounded-xl border bg-black">
      <video ref={ref} src={a.url} controls preload="metadata" playsInline onError={onError} className="block max-h-80 max-w-full" />
      <MediaCaption
        a={a}
        icon={<Play className="size-3" />}
        onExpand={() => {
          ref.current?.pause();
          setBig(true);
        }}
      />
      <VideoDialog a={big ? a : null} onClose={() => setBig(false)} />
    </div>
  );
}

/** Watch a video large, inside the app (Gorgias serves files as downloads, so a new tab would download it). */
export function VideoDialog({ a, onClose }: { a: Attachment | null; onClose: () => void }) {
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[min(92vw,1100px)] border-0 bg-transparent p-0 shadow-none sm:max-w-[min(92vw,1100px)]">
        <DialogTitle className="sr-only">{a?.name ?? "Видео"}</DialogTitle>
        {a && (
          <div className="flex flex-col items-center gap-2">
            <video src={a.url} controls autoPlay playsInline className="max-h-[82vh] max-w-full rounded-xl bg-black shadow-2xl" />
            <div className="flex items-center gap-3 rounded-full bg-black/70 px-3 py-1.5 text-xs text-white">
              <span className="max-w-72 truncate">{a.name}</span>
              {sizeLabel(a.size) && <span className="text-white/60">{sizeLabel(a.size)}</span>}
              <a href={a.url} download={a.name} aria-label="Свали" title="Свали" className="hover:text-white/70">
                <Download className="size-3.5" />
              </a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AudioItem({ a }: { a: Attachment }) {
  const { ref, failed, onError } = useMediaFailed<HTMLAudioElement>();
  if (failed) return <FileCard a={a} note="Аудиото не може да се пусне тук" />;
  return (
    <div className="w-72 max-w-full rounded-xl border bg-background p-2">
      <audio ref={ref} src={a.url} controls preload="metadata" onError={onError} className="w-full" />
      <MediaCaption a={a} light />
    </div>
  );
}

function FileCard({ a, note }: { a: Attachment; note?: string }) {
  return (
    <a
      href={a.url}
      target="_blank"
      rel="noreferrer"
      className="flex max-w-64 items-center gap-2.5 rounded-xl border bg-background px-3 py-2 text-left transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
        <FileText className="size-4 text-muted-foreground" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium text-foreground">{a.name}</span>
        <span className="block text-[11px] text-muted-foreground">{note ?? (sizeLabel(a.size) || "Отвори")}</span>
      </span>
      <Download className="size-3.5 shrink-0 text-muted-foreground" />
    </a>
  );
}

function MediaCaption({ a, icon, light, onExpand }: { a: Attachment; icon?: React.ReactNode; light?: boolean; onExpand?: () => void }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-2.5 py-1.5 text-[11px]",
        light ? "text-muted-foreground" : "bg-zinc-900 text-white/70",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{a.name}</span>
      {sizeLabel(a.size) && <span>{sizeLabel(a.size)}</span>}
      {onExpand && (
        <button type="button" onClick={onExpand} className={light ? "hover:text-foreground" : "hover:text-white"} aria-label="Гледай на голям екран" title="Гледай на голям екран">
          <Maximize2 className="size-3" />
        </button>
      )}
      <a href={a.url} download={a.name} className={light ? "hover:text-foreground" : "hover:text-white"} aria-label="Свали" title="Свали">
        <Download className="size-3" />
      </a>
    </div>
  );
}

function Lightbox({ images, index, onIndex }: { images: Attachment[]; index: number | null; onIndex: (i: number | null) => void }) {
  const a = index === null ? null : images[index];
  const go = (d: number) => index !== null && onIndex((index + d + images.length) % images.length);
  return (
    <Dialog open={index !== null} onOpenChange={(o) => !o && onIndex(null)}>
      <DialogContent
        // Hugs the photo: no frame around it, and a click anywhere outside the photo closes it.
        showCloseButton={false}
        className="w-auto max-w-[92vw] gap-0 rounded-none border-0 bg-transparent p-0 shadow-none ring-0 sm:max-w-[92vw]"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(1);
          if (e.key === "ArrowLeft") go(-1);
        }}
      >
        <DialogTitle className="sr-only">{a?.name ?? "Снимка"}</DialogTitle>
        {a && (
          <div className="relative flex flex-col items-center gap-2">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- remote file from Gorgias */}
              <img src={a.url} alt={a.name} className="block max-h-[82vh] max-w-[92vw] rounded-xl object-contain shadow-2xl" />
              <button
                type="button"
                onClick={() => onIndex(null)}
                aria-label="Затвори"
                className="absolute -top-3 -right-3 flex size-8 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg ring-1 ring-black/10 transition hover:scale-110"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex items-center gap-3 rounded-full bg-black/70 px-3 py-1.5 text-xs text-white">
              {images.length > 1 && (
                <button type="button" onClick={() => go(-1)} aria-label="Предишна" className="hover:text-white/70">
                  <ChevronLeft className="size-4" />
                </button>
              )}
              <span className="max-w-72 truncate">{a.name}</span>
              {images.length > 1 && (
                <span className="tabular-nums text-white/60">
                  {index! + 1} / {images.length}
                </span>
              )}
              <a href={a.url} target="_blank" rel="noreferrer" aria-label="Отвори оригинала" className="hover:text-white/70">
                <Download className="size-3.5" />
              </a>
              {images.length > 1 && (
                <button type="button" onClick={() => go(1)} aria-label="Следваща" className="hover:text-white/70">
                  <ChevronRight className="size-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Every file in the conversation, for the side panel: photo thumbnails (click to enlarge, browse all),
 * then videos, audio and other files. Newest first.
 */
export function ConversationFiles({ items, max = 12 }: { items: Attachment[]; max?: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [video, setVideo] = useState<Attachment | null>(null);
  const withKind = items.map((a) => ({ ...a, kind: kindOf(a) }));
  const images = withKind.filter((a) => a.kind === "image");
  const media = withKind.filter((a) => a.kind === "video" || a.kind === "audio");
  const files = withKind.filter((a) => a.kind === "file");
  const shownImages = all ? images : images.slice(0, max);

  return (
    <div className="space-y-3">
      {images.length > 0 && (
        <div>
          <div className="grid grid-cols-4 gap-1.5">
            {shownImages.map((a, i) => (
              <button
                key={a.url}
                type="button"
                onClick={() => setOpen(i)}
                title={a.name}
                className="aspect-square overflow-hidden rounded-lg border bg-muted/50 transition hover:brightness-90 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- remote files from Gorgias */}
                <img src={a.url} alt={a.name} loading="lazy" className="size-full object-cover" />
              </button>
            ))}
          </div>
          {images.length > max && (
            <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs text-indigo-600 hover:underline">
              {all ? "Покажи по-малко" : `Покажи всички ${images.length} снимки`}
            </button>
          )}
        </div>
      )}
      {(media.length > 0 || files.length > 0) && (
        <ul className="space-y-1">
          {[...media, ...files].map((a) => (
            <li key={a.url}>
              <a
                href={a.url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  if (a.kind !== "video") return;
                  e.preventDefault();
                  setVideo(a);
                }}
                className="-mx-1.5 flex items-center gap-2 rounded-lg px-1.5 py-1 text-[12.5px] transition-colors hover:bg-black/[0.04]"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
                  {a.kind === "video" ? (
                    <Play className="size-3.5 text-muted-foreground" />
                  ) : a.kind === "audio" ? (
                    <Music className="size-3.5 text-muted-foreground" />
                  ) : (
                    <FileText className="size-3.5 text-muted-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                {sizeLabel(a.size) && <span className="shrink-0 text-[11px] text-muted-foreground">{sizeLabel(a.size)}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
      <Lightbox images={images} index={open} onIndex={setOpen} />
      <VideoDialog a={video} onClose={() => setVideo(null)} />
    </div>
  );
}
