import mr from "@/locales/mr.json";
import hi from "@/locales/hi.json";
import en from "@/locales/en.json";
import type { Lang } from "./types";

export type LocaleDict = typeof en;

const DICTS: Record<Lang, LocaleDict> = {
  mr: mr as LocaleDict,
  hi: hi as LocaleDict,
  en,
};

export function normalizeLang(input: unknown): Lang {
  if (input === "mr" || input === "hi" || input === "en") {
    return input;
  }
  return "mr";
}

export function getDictionary(lang: Lang): LocaleDict {
  return DICTS[lang] ?? DICTS.mr;
}

export function getLocaleStringByKey(lang: Lang, key: string): string | null {
  const dict = getDictionary(lang) as unknown as Record<string, unknown>;
  const parts = key.split(".");
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === "object" && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  return typeof current === "string" ? current : null;
}
