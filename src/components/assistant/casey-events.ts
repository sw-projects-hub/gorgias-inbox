/** Кейси (in the side panel) asks the composer for an AI draft that follows its next step. */
export const CASEY_DRAFT_EVENT = "casey:draft";

export const askComposerForDraft = (conversationId: string, instructions: string) =>
  window.dispatchEvent(new CustomEvent(CASEY_DRAFT_EVENT, { detail: { conversationId, instructions } }));

/** Кейси mode hands its reply to the full composer ("В пълния редактор"). */
export const CASEY_FILL_EVENT = "casey:fill";
export const fillComposer = (conversationId: string, text: string) =>
  window.dispatchEvent(new CustomEvent(CASEY_FILL_EVENT, { detail: { conversationId, text } }));

/* A draft for a case that isn't open yet (Кейси opens it first): the composer picks it up when it mounts. */
const PENDING = "casey-pending-draft";

export function queueDraftFor(conversationId: string, instructions: string) {
  sessionStorage.setItem(PENDING, JSON.stringify({ conversationId, instructions }));
}

export function takeQueuedDraft(conversationId: string): string | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(PENDING) ?? "null") as { conversationId: string; instructions: string } | null;
    if (d?.conversationId !== conversationId) return null;
    sessionStorage.removeItem(PENDING);
    return d.instructions;
  } catch {
    return null;
  }
}
