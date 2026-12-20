/**
 * The open case the user just marked unread. The list hides the unread dot on the open row
 * (opening marks it read), except for this one; set before the server answers, so the dot shows at once.
 */
let kept: string | null = null;
const listeners = new Set<() => void>();

export const getKeptUnread = () => kept;
export function setKeptUnread(id: string | null) {
  kept = id;
  listeners.forEach((l) => l());
}
export function subscribeKeptUnread(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
