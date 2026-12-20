/** Link to a single comment on Facebook / Instagram, when Gorgias gave one (Facebook does; Instagram only for the post). */
export const commentLink = (source: unknown) =>
  (source as { extra?: { permalink?: string } } | null)?.extra?.permalink ?? null;
