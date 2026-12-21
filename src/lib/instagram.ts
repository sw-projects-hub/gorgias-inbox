/** Profile link for an Instagram username, or null when the text is not one (a display name, a phone). */
export function instagramUrl(name: string | null | undefined): string | null {
  const n = (name ?? "").trim().replace(/^@/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(n) ? `https://www.instagram.com/${n}/` : null;
}
