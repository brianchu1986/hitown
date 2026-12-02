import { normalizeTownId } from "@/lib/pricing";
import type {
  LocalizedText,
  MarketplaceCompatibility,
  Town,
  TownCompatibilityEntry,
} from "@/types/hitown";

/**
 * Starter town references that Niaga AI's authoritative nationwide registry classifies
 * as postal-parent-only (`town_id: null`, `postal_parent_id: <parent>`).
 *
 * These must NEVER be silently converted into active marketplace destinations or merged
 * into the authoritative 397-town list. When encountered in saved preferences, links, or
 * queries, Hi!Town shows contextual guidance and asks the customer to choose a valid town.
 */
export const POSTAL_PARENT_STARTER_LABELS: Record<string, LocalizedText> = {
  kampung_raja_phg: {
    en: "Kampung Raja (Pahang)",
    bm: "Kampung Raja (Pahang)",
    zh: "甘榜拉惹（彭亨）",
  },
  kampung_raja_trg: {
    en: "Kampung Raja (Terengganu)",
    bm: "Kampung Raja (Terengganu)",
    zh: "甘榜拉惹（登嘉楼）",
  },
  cheras_kl: {
    en: "Cheras (KL)",
    bm: "Cheras (KL)",
    zh: "蕉赖（吉隆坡）",
  },
  kepong: {
    en: "Kepong",
    bm: "Kepong",
    zh: "甲洞",
  },
  bangsar: {
    en: "Bangsar",
    bm: "Bangsar",
    zh: "孟沙",
  },
};

export const FALLBACK_POSTAL_PARENT_MAP: Record<string, TownCompatibilityEntry> = {
  kampung_raja_phg: { town_id: null, postal_parent_id: "pahang_cameron_highlands" },
  kampung_raja_trg: { town_id: null, postal_parent_id: "terengganu_besut" },
  cheras_kl: { town_id: null, postal_parent_id: "kuala_lumpur" },
  kepong: { town_id: null, postal_parent_id: "kuala_lumpur" },
  bangsar: { town_id: null, postal_parent_id: "kuala_lumpur" },
};

export type TownSelectionResolution =
  | {
      kind: "canonical";
      town: Town;
      mappedFromStarterId?: string;
    }
  | {
      kind: "postal_parent";
      starterId: string;
      starterName: LocalizedText;
      postalParentId: string;
      postalParentTown: Town | null;
    }
  | {
      kind: "unknown";
      requestedId: string;
    };

function humanizeSlug(slug: string): LocalizedText {
  const label = slug
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return { en: label || slug, bm: label || slug, zh: label || slug };
}

function getCompatibilityTownEntry(
  normalizedId: string,
  compatibility?: MarketplaceCompatibility | null
): TownCompatibilityEntry | null {
  const liveMap = compatibility?.town_ids;
  if (liveMap && typeof liveMap === "object") {
    const direct = liveMap[normalizedId];
    if (direct && typeof direct === "object") {
      return {
        town_id: typeof direct.town_id === "string" && direct.town_id.trim()
          ? normalizeTownId(direct.town_id)
          : null,
        postal_parent_id:
          typeof direct.postal_parent_id === "string" && direct.postal_parent_id.trim()
            ? normalizeTownId(direct.postal_parent_id)
            : null,
      };
    }
  }
  return FALLBACK_POSTAL_PARENT_MAP[normalizedId] ?? null;
}

/**
 * Resolves a requested or saved town ID against the authoritative town registry and
 * Niaga AI's `compatibility.town_ids` table.
 *
 * - Exact canonical towns return `kind: "canonical"`.
 * - Preserved starter IDs mapped to a canonical `town_id` return `kind: "canonical"`.
 * - Postal-parent-only starter references (`town_id: null`, `postal_parent_id: ...`)
 *   return `kind: "postal_parent"` so callers NEVER silently convert them into active
 *   marketplace destinations.
 */
export function resolveTownSelection(
  rawTownId: string | null | undefined,
  towns: Town[],
  compatibility?: MarketplaceCompatibility | null
): TownSelectionResolution {
  const normalized = normalizeTownId(rawTownId || "batu_pahat");

  const exact = towns.find((item) => normalizeTownId(item.id) === normalized);
  if (exact) {
    return { kind: "canonical", town: exact };
  }

  const compatEntry = getCompatibilityTownEntry(normalized, compatibility);
  if (compatEntry) {
    if (compatEntry.town_id) {
      const mappedTown = towns.find(
        (item) => normalizeTownId(item.id) === normalizeTownId(compatEntry.town_id!)
      );
      if (mappedTown) {
        return {
          kind: "canonical",
          town: mappedTown,
          mappedFromStarterId: normalized,
        };
      }
    }

    if (compatEntry.postal_parent_id) {
      const parentId = normalizeTownId(compatEntry.postal_parent_id);
      const parentTown =
        towns.find((item) => normalizeTownId(item.id) === parentId) ?? null;
      return {
        kind: "postal_parent",
        starterId: normalized,
        starterName: POSTAL_PARENT_STARTER_LABELS[normalized] ?? humanizeSlug(normalized),
        postalParentId: parentId,
        postalParentTown: parentTown,
      };
    }
  }

  return { kind: "unknown", requestedId: normalized };
}

/**
 * Matches free-text queries (e.g. "Bangsar", "Kepong", "Cheras KL", "孟沙", "甲洞")
 * against postal-parent-only starter references so UI/AI can provide honest contextual
 * guidance instead of pretending they are active destinations or returning a dead end.
 */
export function matchPostalParentByQuery(
  rawQuery: string | null | undefined,
  towns: Town[],
  compatibility?: MarketplaceCompatibility | null
): Extract<TownSelectionResolution, { kind: "postal_parent" }> | null {
  const clean = (rawQuery || "").trim().toLowerCase();
  if (!clean) return null;

  const candidateIds = new Set<string>(Object.keys(FALLBACK_POSTAL_PARENT_MAP));
  if (compatibility?.town_ids) {
    for (const [starterId, entry] of Object.entries(compatibility.town_ids)) {
      if (!entry.town_id && entry.postal_parent_id) {
        candidateIds.add(normalizeTownId(starterId));
      }
    }
  }

  const asciiSlug = clean.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  for (const starterId of candidateIds) {
    const label = POSTAL_PARENT_STARTER_LABELS[starterId] ?? humanizeSlug(starterId);
    const idWords = starterId.replace(/_/g, " ");
    const matches =
      starterId === asciiSlug ||
      idWords === clean ||
      label.en.toLowerCase() === clean ||
      label.bm.toLowerCase() === clean ||
      label.zh.toLowerCase() === clean;

    if (matches) {
      const resolved = resolveTownSelection(starterId, towns, compatibility);
      if (resolved.kind === "postal_parent") {
        return resolved;
      }
    }
  }

  return null;
}

export function isPostalParentOnlyTownId(
  rawTownId: string | null | undefined,
  compatibility?: MarketplaceCompatibility | null
): boolean {
  if (!rawTownId) return false;
  const normalized = normalizeTownId(rawTownId);
  const entry = getCompatibilityTownEntry(normalized, compatibility);
  return Boolean(entry && !entry.town_id && entry.postal_parent_id);
}
