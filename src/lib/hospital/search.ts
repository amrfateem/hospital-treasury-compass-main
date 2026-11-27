/** Arabic-aware "contains" search shared by screens and server aggregates. */
export function normalizeSearch(text: string) {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

export function matches(q: string, ...fields: (string | undefined)[]) {
  const n = normalizeSearch(q);
  return !n || fields.some((f) => !!f && normalizeSearch(f).includes(n));
}
