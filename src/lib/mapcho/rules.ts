/*
 * When a name or a phone is really wrong (not just casing or a missing +39). Used by the scan, as hints
 * for Мапи, and by the screen, which hides name and phone unless one of these says something.
 */

export const DIAL: Record<string, string> = { BG: "359", GR: "30", CZ: "420", SK: "421", PL: "48", HU: "36", HR: "385", LT: "370", IT: "39", RO: "40", SI: "386", AT: "43", DE: "49" };

/** Digits a number has after the country code (a leading 0 of a local number dropped). */
const NATIONAL: Record<string, [number, number]> = {
  BG: [8, 9],
  GR: [10, 10],
  CZ: [9, 9],
  SK: [9, 9],
  PL: [9, 9],
  HU: [8, 9],
  HR: [8, 9],
  LT: [8, 8],
  IT: [6, 11],
  RO: [9, 9],
  SI: [8, 8],
  AT: [7, 13],
  DE: [7, 12],
};

/** A real problem with the phone, in Bulgarian; null when it's fine or only lacks the country code. */
export function phoneTrouble(phone: string, countryCode: string): string | null {
  const cc = countryCode.toUpperCase();
  const raw = phone.trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "Няма телефон";
  const dial = DIAL[cc];
  if (!dial) return digits.length < 7 ? "Телефонът е твърде кратък" : null;
  let national: string;
  if (raw.startsWith("+") || digits.startsWith("00")) {
    const intl = digits.startsWith("00") ? digits.slice(2) : digits;
    if (!intl.startsWith(dial)) {
      const other = Object.entries(DIAL).find(([, d]) => intl.startsWith(d));
      return other ? `Телефонът е с код +${other[1]} (${other[0]}), а поръчката е за ${cc} (+${dial})` : `Телефонът не е с кода на държавата (+${dial})`;
    }
    national = intl.slice(dial.length);
  } else {
    national = digits.startsWith(dial) && digits.length > (NATIONAL[cc]?.[1] ?? 99) ? digits.slice(dial.length) : digits;
  }
  if (cc !== "IT") national = national.replace(/^0/, "");
  const [min, max] = NATIONAL[cc] ?? [6, 13];
  if (national.length < min) return `Телефонът има ${national.length} цифри, а за ${cc} трябват ${min === max ? min : `${min}–${max}`}`;
  if (national.length > max) return `Телефонът има ${national.length} цифри, а за ${cc} трябват ${min === max ? min : `${min}–${max}`}`;
  return null;
}

const VOWELS = /[aeiouyàáâäãåèéêëìíîïòóôöõùúûüýąęėįųūőűăâîаеиоуъюяыэёєіїαεηιουωάέήίόύώ]/i;

/** A name that can't be a real person's: "A A", digits, keyboard mash. (Odd words like "Сив телевизор" are Мапи's call.) */
export function nameTrouble(first: string, last: string): string | null {
  const full = `${first} ${last}`.trim();
  if (!full) return "Няма име";
  const words = full.split(/\s+/);
  if (/\d/.test(full)) return "Името съдържа цифри";
  if (words.every((w) => w.replace(/\./g, "").length <= 1)) return `Името е само инициали („${full}“)`;
  for (const w of words) {
    const letters = w.replace(/[^\p{L}]/gu, "");
    if (letters.length >= 5 && !VOWELS.test(letters)) return `„${w}“ не прилича на име`;
  }
  return null;
}

// Latin letters that look Cyrillic, which the model sometimes slips into a Bulgarian word ("курiерът").
const LOOKALIKE: Record<string, string> = { a: "а", e: "е", o: "о", p: "р", c: "с", x: "х", y: "у", i: "и", k: "к", m: "м", t: "т", h: "н", b: "в", A: "А", E: "Е", O: "О", P: "Р", C: "С", X: "Х", K: "К", M: "М", T: "Т", H: "Н", B: "В", r: "р", l: "л", d: "д", g: "г", s: "с", v: "в", z: "з", u: "у", f: "ф", n: "н", j: "й", R: "Р", L: "Л", D: "Д", G: "Г", S: "С", V: "В", Z: "З", U: "У", F: "Ф", N: "Н" };

/** Mapcho's Bulgarian text, tidied: no Latin letters inside Cyrillic words, field names in Bulgarian. */
export function cleanText(s: string) {
  return s
    .replace(/\b(shipping\s+)?address\s?1\b/gi, "Адрес 1")
    .replace(/\b(shipping\s+)?address\s?2\b/gi, "Адрес 2")
    .replace(/\bzip(\s?code)?\b/gi, "пощенски код")
    .replace(/[\p{L}]+/gu, (w) => (/[а-яА-ЯёЁ]/.test(w) && /[a-zA-Z]/.test(w) ? w.replace(/[a-zA-Z]/g, (ch) => LOOKALIKE[ch] ?? ch) : w));
}
