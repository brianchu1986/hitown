import { hasOutletRequirements, interpretDiscoveryIntent, redactCoordinateText, type DiscoveryIntent } from "@/lib/ai/intent";
import { normalizeTownId } from "@/lib/pricing";
import type { AiConversationContext, AiDiscoveryRequest } from "@/lib/ai/types";

export const MAX_CONVERSATION_OUTLETS = 8;
export const MAX_CONVERSATION_EVENTS = 4;

const clearBudget = /\b(?:forget|remove|clear|ignore|no) (?:the |my )?budget\b|(?:buang|abaikan|tiada) bajet|(?:取消|不设|忽略)预算/i;

export function clearsConversationBudget(prompt: string): boolean {
  return clearBudget.test(prompt);
}

const dates = /\b(?:tomorrow|today|weekend|saturday|sunday|esok|hari ini|sabtu|ahad|hujung minggu)\b|明天|今天|周末|星期[六日]|\b\d{4}-\d{2}-\d{2}\b/i;
const menu = /\b(?:menu|price list|prices?|harga)\b|菜单|餐牌|价钱|价格/i;
const other = /\b(?:other|another) (?:shop|merchant|outlet|cafe|restaurant|branch)\b|(?:kedai|cawangan) lain|另一家|别家/i;
const yes = /^(?:yes(?:,? (?:please|show me|show it))?|please show me|sure|go ahead|ya(?:,? tunjukkan)?|boleh|好(?:的)?|可以|看看吧)[.!?。！？ ]*$/i;
const cheaper = /\b(?:any(?:thing| options)? cheaper|cheaper|less expensive|lebih murah|yang murah)\b|便宜一点|更便宜/i;
const opening = /\b(?:open(?:ing)? (?:hours|now|tomorrow)|is .{1,70} open|when .{1,70} open|buka(?: sekarang| esok)?|waktu operasi)\b|营业|开门/i;
const facilities = /\b(?:does .{1,90} have|is there|check|ada|semak)\b|有没有|有.*吗|检查/i;
const targetedProduct = /^(?:does (?:it|that shop) (?:have|sell)|do they (?:have|sell)|(?:ada|jual) di situ|它(?:有|卖))\s*(.{1,70}?)[?？。.! ]*$/i;
const outletProduct = /^(?:ada(?:kah)?\s+(?!(?:kedai|kafe|restoran|gerai|cawangan)\b)|(?:它)?有没有\s*|看看\s*)(.{1,70}?)[?？。.!！ ]*$/i;
const refinement = /^(?:what about|how about|and|bagaimana dengan|kalau|macam mana dengan|那|那么)\s*(.{1,70}?)[?？。.! ]*$/i;
const clearRequirements = /^(?:forget|remove|clear|ignore|drop|no need (?:for)?|buang|abaikan|tak perlu|tidak perlu)\b|^(?:不用|不需要|取消)|\b(?:is not|isn't) required\b/i;

type ConversationKind = "menu" | "products" | "cheaper" | "constraints" | "other" | "opening" | "facilities" | "events" | "event_details";

export function planConversation(request: AiDiscoveryRequest, nowMs: number) {
  const prompt = request.prompt.normalize("NFKC").trim();
  const context = request.conversationContext;
  const town = normalizeTownId(request.townId);
  const action = request.followUpAction;
  const current = (context?.selected_town_id ?? context?.town_id) === town ? context : undefined;
  const baseIntent = interpretDiscoveryIntent(prompt, clearsConversationBudget(prompt) ? null : request.budgetMaxRm, nowMs);
  const removingRequirements = clearRequirements.test(prompt);
  const removeAccessibility = removingRequirements && /\baccessibility (?:requirements?|filters?)|keperluan kebolehcapaian|无障碍要求/i.test(prompt);
  const removeFacilities = removingRequirements && /\bfacilit(?:y|ies) (?:requirements?|filters?)|keperluan kemudahan|设施要求/i.test(prompt);
  const removed = removingRequirements ? baseIntent.filter : {};
  const removeOutletFilters = removeAccessibility || removeFacilities || hasOutletRequirements(removed);
  const productReference = targetedProduct.exec(prompt);
  const refinementReference = refinement.exec(prompt);
  let kind: ConversationKind | undefined;
  let query: string | undefined;
  if (action) {
    switch (action.type) {
      case "view_merchant_catalog": kind = "menu"; break;
      case "check_outlet_facilities": kind = "facilities"; break;
      case "view_event_details": kind = "event_details"; break;
      case "refine_event_date": kind = "events"; break;
    }
  } else if (current?.topic === "events" && (dates.test(prompt) || (baseIntent.events && refinementReference))) {
    kind = "events";
  } else if (current?.topic === "events" && current.event_ids.length === 1 &&
      (yes.test(prompt) || /\b(?:event details|details about (?:it|that event)|butiran acara)\b|活动详情/i.test(prompt))) {
    kind = "event_details";
  } else if (!baseIntent.events) {
    if (current?.topic === "catalog" && (clearsConversationBudget(prompt) || removeOutletFilters)) kind = "constraints";
    else if (menu.test(prompt) || (current?.outlets.length && yes.test(prompt))) kind = "menu";
    else if (opening.test(prompt) || (current?.outlets.length && dates.test(prompt) && refinementReference)) kind = "opening";
    else if (facilities.test(prompt) && (baseIntent.filter.requiredAccessibilityKeys?.length ||
        baseIntent.filter.requiredFacilityTypes?.length || baseIntent.filter.anyFacilityGroups?.length ||
        baseIntent.filter.requireAccessibleParking)) kind = "facilities";
    else if (other.test(prompt)) kind = "other";
    else if (cheaper.test(prompt)) kind = "cheaper";
    else if (current?.topic === "catalog") {
      const product = productReference ?? refinementReference ?? (current.focused_outlet ? outletProduct.exec(prompt) : null);
      if (product) {
        kind = "products";
        query = product[1].trim();
      }
    }
  }

  const actionOutlet = action && "outlet" in action ? action.outlet : undefined;
  const actionInScope = !action || (current?.town_id === action.town_id &&
    (!actionOutlet || current.outlets.some((ref) => ref.merchant_id === actionOutlet.merchant_id && ref.outlet_id === actionOutlet.outlet_id)));
  const recent = kind && actionInScope &&
    current?.topic === (kind === "events" || kind === "event_details" ? "events" : "catalog")
    ? current : undefined;
  const inheritedBudget = recent?.budget_max_rm;
  const budget = Math.min(baseIntent.budgetMaxRm ?? Infinity, clearsConversationBudget(prompt) ? Infinity : inheritedBudget ?? Infinity);
  const currentFilter = kind === "facilities" || removeOutletFilters ? {} : baseIntent.filter;
  const inheritedAccessibility = (recent?.accessibility ?? []).filter((key) =>
    !removeAccessibility && !removed.requiredAccessibilityKeys?.includes(key));
  const inheritedFacilities = (recent?.facilities ?? []).filter((facility) =>
    !removeFacilities && !removed.requiredFacilityTypes?.includes(facility));
  const inheritedGroups = [...(recent?.facility_groups ?? []).filter((group) => !removeFacilities &&
    !removed.anyFacilityGroups?.some((removedGroup) => group.length === removedGroup.length && group.every((key) => removedGroup.includes(key)))),
    ...(currentFilter.anyFacilityGroups ?? [])];
  const filter = {
    ...currentFilter,
    requiredAccessibilityKeys: [...new Set([...inheritedAccessibility, ...(currentFilter.requiredAccessibilityKeys ?? [])])],
    requiredFacilityTypes: [...new Set([...inheritedFacilities, ...(currentFilter.requiredFacilityTypes ?? [])])],
    anyFacilityGroups: [...new Map(inheritedGroups.map((group) => [group.join(","), group])).values()].slice(0, 4),
    requireAccessibleParking: Boolean((recent?.accessible_parking && !removeAccessibility && !removeFacilities &&
      !removed.requireAccessibleParking) || currentFilter.requireAccessibleParking),
  };
  const eventIntent = kind === "events" || kind === "event_details"
    ? interpretDiscoveryIntent("events " + (action?.type === "refine_event_date" ? action.timeframe : prompt), null, nowMs)
    : undefined;
  const intent: DiscoveryIntent = {
    ...baseIntent,
    filter,
    budgetMaxRm: Number.isFinite(budget) ? budget : null,
    ...(eventIntent ? { events: true, eventWindow: eventIntent.eventWindow } : {}),
  };

  return {
    kind, recent, action, query, targetProducts: Boolean(productReference), facilityQuestion: baseIntent.filter,
    futureOpening: kind === "opening" && (dates.test(prompt) && !/today|hari ini|今天/i.test(prompt)),
    baseIntent, intent,
  };
}

export type ConversationPlan = ReturnType<typeof planConversation>;

export function conversationProductQuery(context: AiConversationContext | undefined): string | undefined {
  if (!context || context.topic !== "catalog") return undefined;
  if (context.product_query !== undefined) return context.product_query ?? undefined;
  return context.outlets.some((ref) => ref.product_id) ? context.query : undefined;
}

export function conversationHintsForModel(context: AiConversationContext | undefined): string {
  if (!context) return "";
  const { town_id, topic, outlets, event_ids, query, product_query, budget_max_rm } = context;
  return JSON.stringify({ town_id, topic, outlets, event_ids, query: query && redactCoordinateText(query),
    product_query: product_query && redactCoordinateText(product_query), budget_max_rm });
}
