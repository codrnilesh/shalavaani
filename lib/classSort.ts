import type { ClassRecord } from "./types";

const SPECIAL_STAGE_ORDER: Record<string, number> = {
  nursery: -3,
  "jr.kg": -2,
  jrkg: -2,
  lkg: -2,
  "sr.kg": -1,
  srkg: -1,
  ukg: -1,
  kg: -1,
};

export function parseStandardAndDivision(cls: {
  name: string;
  standard?: string | null;
  division?: string | null;
}): { standard: string; division: string } {
  if (cls.standard && cls.standard.trim()) {
    return {
      standard: cls.standard.trim(),
      division: (cls.division || "").trim().toUpperCase(),
    };
  }
  const parts = cls.name.trim().split(/[-\s]+/);
  if (parts.length >= 2) {
    return {
      standard: parts[0].trim(),
      division: parts.slice(1).join("-").trim().toUpperCase(),
    };
  }
  return { standard: cls.name.trim(), division: "" };
}

function standardSortWeight(standard: string): number {
  const lower = standard.toLowerCase().replace(/\s+/g, "");
  if (lower in SPECIAL_STAGE_ORDER) {
    return SPECIAL_STAGE_ORDER[lower];
  }
  const numMatch = /\d+/.exec(standard);
  if (numMatch) {
    return Number.parseInt(numMatch[0], 10);
  }
  return 1000;
}

export function sortClassesNaturally<T extends Pick<ClassRecord, "name" | "standard" | "division">>(
  list: T[]
): T[] {
  return [...list].sort((a, b) => {
    const pa = parseStandardAndDivision(a);
    const pb = parseStandardAndDivision(b);
    const wa = standardSortWeight(pa.standard);
    const wb = standardSortWeight(pb.standard);
    if (wa !== wb) return wa - wb;
    const stdCmp = pa.standard.localeCompare(pb.standard, undefined, {
      numeric: true,
      sensitivity: "base",
    });
    if (stdCmp !== 0) return stdCmp;
    return pa.division.localeCompare(pb.division, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });
}

export function buildClassDisplayName(
  standard: string,
  division?: string | null
): string {
  const cleanStd = standard.trim();
  const cleanDiv = (division || "").trim().toUpperCase();
  return cleanDiv ? `${cleanStd}-${cleanDiv}` : cleanStd;
}
