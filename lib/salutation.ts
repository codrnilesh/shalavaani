import type { Lang, SalutationCode } from "./types";

export const SALUTATION_OPTIONS: Array<{
  code: SalutationCode;
  labels: Record<Lang, string>;
}> = [
  { code: "mr", labels: { mr: "श्री.", hi: "श्री", en: "Mr." } },
  { code: "mrs", labels: { mr: "सौ.", hi: "श्रीमती", en: "Mrs." } },
  { code: "ms", labels: { mr: "कु.", hi: "सुश्री", en: "Ms." } },
  { code: "dr", labels: { mr: "डॉ.", hi: "डॉ.", en: "Dr." } },
];

export function isValidSalutation(val: unknown): val is SalutationCode {
  return val === "mr" || val === "mrs" || val === "ms" || val === "dr";
}

export function getSalutationLabel(
  salutation: string | null | undefined,
  lang: Lang
): string {
  if (!salutation) return "";
  const found = SALUTATION_OPTIONS.find((s) => s.code === salutation);
  if (found) return found.labels[lang];
  return salutation;
}

export function formatPersonName(
  salutation: string | null | undefined,
  name: string | null | undefined,
  lang: Lang,
  fallback = ""
): string {
  const cleanName = (name || "").trim();
  if (!cleanName) return fallback;
  const prefix = getSalutationLabel(salutation, lang);
  return prefix ? `${prefix} ${cleanName}` : cleanName;
}
