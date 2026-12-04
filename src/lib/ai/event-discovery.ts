import {
  eventOverlapsMalaysiaDateWindow,
  isEventsEnabledInCategories,
  isValidEventId,
  normalizeCommunityEvent,
} from "@/lib/events-shared";
import type { EventDateWindow } from "@/lib/ai/intent";
import type { CommunityEvent, MarketplaceConfigSnapshot } from "@/types/hitown";

export type AiEventsStatus =
  "disabled" | "unavailable" | "town_inactive" | "invalid_dates" | "no_matches" | "available";

export function eventAvailability(config: MarketplaceConfigSnapshot): AiEventsStatus {
  if (config.is_expired || !config.authoritative) return "unavailable";
  return isEventsEnabledInCategories(config.categories) ? "available" : "disabled";
}

export function isEligibleAiEvent(
  event: CommunityEvent,
  config: MarketplaceConfigSnapshot,
  nowMs: number,
  window?: EventDateWindow,
): boolean {
  return eventAvailability(config) === "available" && !!normalizeCommunityEvent(event) &&
    isValidEventId(event.event_id) && !event.event_id.startsWith("evt_preview_") &&
    event.publication_revision > 0 && Date.parse(event.published_at) <= nowMs &&
    event.marketplace_category_id === "events_activities" &&
    config.towns.some((town) => town.id === event.town_id && town.status === "active") &&
    Date.parse(event.ends_at) > nowMs &&
    (!window || eventOverlapsMalaysiaDateWindow(event, window.from, window.to));
}
