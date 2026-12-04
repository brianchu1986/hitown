import {
  addMalaysiaDays,
  getMalaysiaWeekendWindow,
  toMalaysiaCalendarDate,
} from "@/lib/events-shared";
import {
  computeHaversineDistanceMeters,
  validateCoordinates,
  type OutletFacilityAccessibilityFilter,
} from "@/lib/location";
import type { OutletAccessibilityKey, OutletCoordinates, OutletNearbyFacilityType } from "@/types/hitown";

const accessibilityPatterns: Record<OutletAccessibilityKey, RegExp> = {
  wheelchair_accessible_entrance: /(?:wheelchair[\s-]*(?:accessible[\s-]*)?entrance|accessible entrance|pintu masuk[^.!?]{0,30}kerusi roda|无障碍入口|轮椅入口)/i,
  wheelchair_accessible_seating: /(?:wheelchair[^.!?]{0,25}seating|accessible seating|tempat duduk[^.!?]{0,30}kerusi roda|轮椅座位|无障碍座位)/i,
  accessible_toilet: /(?:accessible (?:toilet|restroom|bathroom)|tandas oku|无障碍(?:厕所|洗手间))/i,
  step_free_access: /(?:step[\s-]*free|no steps|tanpa tangga|无台阶|无梯级)/i,
  oku_parking: /(?:accessible parking|disabled parking|oku parking|parkir oku|tempat letak kereta oku|无障碍停车)/i,
  family_friendly_facilities: /(?:family[\s-]*friendly|mesra keluarga|亲子设施|家庭友好)/i,
  baby_changing_facilities: /(?:baby[\s-]*changing|tukar lampin|换尿布|婴儿护理)/i,
};

export interface EventDateWindow { from: string; to: string }

export function resolveEventDateWindow(
  input: { timeframe?: string; from?: string; to?: string }, nowMs: number,
): EventDateWindow | null {
  const today = toMalaysiaCalendarDate(nowMs);
  const day = (delta: number) => addMalaysiaDays(today.dayStartUtcMs, delta).dateKey;
  if (input.from || input.to) {
    const from = input.from ?? input.to!;
    const to = input.to ?? from;
    const parse = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
      const time = Date.parse(value + "T00:00:00+08:00");
      return Number.isFinite(time) && toMalaysiaCalendarDate(time).dateKey === value ? time : NaN;
    };
    const start = parse(from);
    const end = parse(to);
    if (!Number.isFinite(start) || !Number.isFinite(end) ||
        from < today.dateKey || to > day(60) || start > end || end - start > 30 * 86_400_000) return null;
    return { from, to };
  }
  const weekend = getMalaysiaWeekendWindow(nowMs);
  switch (input.timeframe) {
    case "today": return { from: day(0), to: day(0) };
    case "tomorrow": return { from: day(1), to: day(1) };
    case "weekend": return { from: weekend.saturday.dateKey, to: weekend.sunday.dateKey };
    case "saturday": {
      const date = day((6 - today.dayOfWeek + 7) % 7);
      return { from: date, to: date };
    }
    case "sunday": return { from: weekend.sunday.dateKey, to: weekend.sunday.dateKey };
    default: return { from: day(0), to: day(6) };
  }
}

export interface DiscoveryIntent {
  nearby: boolean;
  events: boolean;
  filter: OutletFacilityAccessibilityFilter;
  budgetMaxRm: number | null;
  eventWindow?: EventDateWindow | null;
}

export function interpretDiscoveryIntent(prompt: string, budgetMaxRm: number | null = null, nowMs = Date.now()): DiscoveryIntent {
  const requiredAccessibilityKeys = (Object.keys(accessibilityPatterns) as OutletAccessibilityKey[])
    .filter((key) => accessibilityPatterns[key].test(prompt));
  if (!requiredAccessibilityKeys.length && /wheelchair|kerusi roda|轮椅/i.test(prompt)) {
    requiredAccessibilityKeys.push("wheelchair_accessible_entrance");
  }

  const requiredFacilityTypes: OutletNearbyFacilityType[] = [];
  const anyFacilityGroups: OutletNearbyFacilityType[][] = [];
  if (/surau|祈祷室|祈祷场所/i.test(prompt)) {
    if (/nearby surau|near (?:a )?surau|berdekatan[^.!?]{0,20}surau|surau berdekatan|附近[^。]{0,8}祈祷室/i.test(prompt)) {
      requiredFacilityTypes.push("nearby_surau");
    } else if (/on[\s-]?site surau|surau di premis|店内祈祷室/i.test(prompt)) {
      requiredFacilityTypes.push("onsite_surau");
    } else {
      anyFacilityGroups.push(["onsite_surau", "nearby_surau"]);
    }
  }
  if (/public (?:toilet|restroom)|tandas awam|公共(?:厕所|洗手间)/i.test(prompt)) {
    requiredFacilityTypes.push("nearby_public_toilets");
  }
  if (/public parking|parkir awam|公共停车/i.test(prompt)) {
    requiredFacilityTypes.push("public_parking");
  } else if (!requiredAccessibilityKeys.includes("oku_parking") && /\bparking\b|parkir|停车/i.test(prompt)) {
    anyFacilityGroups.push(["public_parking", "accessible_parking"]);
  }
  // A request for OKU parking asks for the outlet's specific assertion.
  // Generic accessible parking can also use a disclosed nearby facility.
  const requireAccessibleParking = requiredAccessibilityKeys.includes("oku_parking") &&
    /accessible parking|无障碍停车/i.test(prompt) && !/oku parking|parkir oku/i.test(prompt);
  if (requireAccessibleParking) requiredAccessibilityKeys.splice(requiredAccessibilityKeys.indexOf("oku_parking"), 1);

  const amount = /(?:\b(under|below|less than|up to|max(?:imum)?|budget(?: of)?|bawah|kurang daripada|sehingga)\s*|(?:低于|少于|不超过|预算)\s*)(?:RM|MYR)\s*(\d{1,4}(?:\.\d{1,2})?)/i.exec(prompt);
  const parsedSen = amount ? Math.round(Number(amount[2]) * 100) : 0;
  const strict = !!amount && /under|below|less|bawah|kurang|低于|少于/i.test(amount[0]);
  const promptBudget = parsedSen > 1 && parsedSen <= 100_000 ? (parsedSen - (strict ? 1 : 0)) / 100 : null;
  const budget = Math.min(budgetMaxRm ?? Infinity, promptBudget ?? Infinity);
  const events = /\b(?:events?|community (?:market|activities)|festival|what(?:'s| is) (?:on|happening)|acara|aktiviti|pesta)\b|活动|市集|有什么节目|音乐会|节庆|展览/i.test(prompt);
  const dates = prompt.match(/\b\d{4}-\d{2}-\d{2}\b/g);
  const timeframe = /saturday|sabtu|星期六|周六/i.test(prompt) ? "saturday"
    : /sunday|ahad|星期日|周日/i.test(prompt) ? "sunday"
    : /weekend|hujung minggu|周末|週末/i.test(prompt) ? "weekend"
    : /tomorrow|esok|明天/i.test(prompt) ? "tomorrow"
    : /today|hari ini|今天/i.test(prompt) ? "today"
    : /(?:next|coming)\s+(?:7|seven)\s+days|(?:7|tujuh) hari|未来[七7]天/i.test(prompt) ? "week" : undefined;
  return {
    nearby: /\b(?:near me|nearby (?:[a-z]+ ){0,2}(?:shops?|stores?|merchants?|outlets?|caf[eé]s?|restaurants?)|closest to me|nearest (?:shops?|stores?|caf[eé]s?)|around me|kedai berdekatan|dekat saya|berhampiran saya)\b|我附近|离我最近|附近(?:商家|店铺|咖啡店|餐厅)/i.test(prompt),
    events,
    filter: { requiredAccessibilityKeys, requiredFacilityTypes, anyFacilityGroups, requireAccessibleParking },
    budgetMaxRm: Number.isFinite(budget) ? budget : null,
    eventWindow: events && (dates || timeframe)
      ? resolveEventDateWindow(dates ? { from: dates[0], to: dates[1] } : { timeframe }, nowMs)
      : undefined,
  };
}

export function hasOutletRequirements(filter: OutletFacilityAccessibilityFilter): boolean {
  return Boolean(filter.requiredAccessibilityKeys?.length || filter.requiredFacilityTypes?.length || filter.anyFacilityGroups?.length || filter.requireAccessibleParking);
}

export function redactCoordinateText(text: string): string {
  return text
    .replace(/\b(?:lat(?:itude)?|lng|lon(?:gitude)?)\s*[:=]?\s*[+-]?\d{1,3}\.\d+/gi, "[location removed]")
    .replace(/[+-]?\d{1,3}\.\d+\s*[,，;]\s*[+-]?\d{1,3}\.\d+/g, "[location removed]");
}

export function rankNearbyRecommendations<T extends { town_id: string; outlet_coordinates?: OutletCoordinates | null }>(
  items: readonly T[], townId: string, sessionCoordinates: OutletCoordinates | null,
) {
  const customer = validateCoordinates(sessionCoordinates);
  return items.map((item) => {
    const outlet = item.town_id === townId ? validateCoordinates(item.outlet_coordinates) : null;
    return { item, distance: customer && outlet ? computeHaversineDistanceMeters(customer, outlet) : null };
  }).sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
}
