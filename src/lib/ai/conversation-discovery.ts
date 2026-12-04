import { RunContext } from "@openai/agents";
import type { ConversationPlan } from "@/lib/ai/conversation";
import type { AgentRawOutput } from "@/lib/ai/grounding";
import type { createDiscoveryTools, ObservedCatalogContext } from "@/lib/ai/tools";
import { hasOutletRequirements } from "@/lib/ai/intent";
import { filterMerchantCardsByAccessibilityAndFacilities } from "@/lib/location";
import type { AiOutletReference } from "@/lib/ai/types";
import type { MerchantOutletCard } from "@/types/hitown";

function outletKey(reference: AiOutletReference): string {
  return reference.merchant_id + "::" + reference.outlet_id;
}

function cardKey(card: MerchantOutletCard): string {
  return card.merchant.id + "::" + card.outlet.id;
}

function searchableName(value: string): string {
  return " " + value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
}

function namedOutlets(prompt: string, cards: MerchantOutletCard[]): MerchantOutletCard[] {
  const words = searchableName(prompt);
  const contains = (name: string) => name.trim().length >= 2 &&
    (words.includes(name) || (/\p{Script=Han}/u.test(name) && words.includes(name.trim())));
  const matches = cards.map((card) => {
    const merchant = searchableName(card.merchant.merchant_name);
    const outlet = searchableName(card.outlet.outlet_name);
    const score = Math.max(
      contains(merchant) ? merchant.length : 0,
      outlet !== merchant && contains(outlet) ? outlet.length + merchant.length : 0,
    );
    return { card, score };
  });
  const best = Math.max(0, ...matches.map((match) => match.score));
  return best ? matches.filter((match) => match.score === best).map((match) => match.card) : [];
}

export async function executeConversationPlan(options: {
  plan: ConversationPlan;
  prompt: string;
  tools: ReturnType<typeof createDiscoveryTools>;
  observed: ObservedCatalogContext;
  signal: AbortSignal;
}): Promise<AgentRawOutput | null> {
  const { plan, prompt, tools, observed, signal } = options;
  const { kind, action, recent, intent } = plan;
  if (!kind) return null;

  const invoke = async (name: string, input: Record<string, unknown> = {}) => {
    signal.throwIfAborted();
    const selected = tools.find((tool) => tool.name === name)!;
    const raw = await selected.invoke(new RunContext(), JSON.stringify(input));
    signal.throwIfAborted();
    return JSON.parse(String(raw));
  };
  const result = (cards: MerchantOutletCard[] = [], includeProducts = false): AgentRawOutput => ({
    reply: "",
    merchants: cards.map(({ merchant, outlet }) => ({ merchant_id: merchant.id, outlet_id: outlet.id })),
    products: includeProducts ? [...observed.productsByOutletKey.values()].map((p) => ({
      product_id: p.id, merchant_id: p.merchant_id, outlet_id: p.outlet_id,
    })) : [],
    events: [...observed.eventsById.keys()].map((event_id) => ({ event_id })),
    budget_summary: null,
    follow_up_suggestions: [],
    data_notes: [],
  });
  if (kind === "events" || kind === "event_details") {
    if (observed.eventsStatus !== null) return result();
    if (kind === "event_details") {
      const eventId = action?.type === "view_event_details" ? action.event_id : recent?.event_ids[0];
      observed.searchQuery = recent?.query;
      if (eventId) await invoke("get_event_details", { event_id: eventId });
    } else {
      await invoke("search_events", { keyword: recent?.query });
    }
    return result();
  }

  const scope = await tools.readConversationTown().catch(() => {
    observed.catalogErrors.push("conversation_catalog_unavailable");
    return null;
  });
  signal.throwIfAborted();
  if (!scope) return result();
  const references = recent?.town_id === scope.townId ? recent.outlets : [];
  const exactAction = action && "outlet" in action ? action : undefined;
  if (exactAction && exactAction.town_id !== scope.townId) {
    observed.conversationAnswer = { kind: "stale" };
    return result();
  }
  const named = exactAction ? [] : namedOutlets(prompt, scope.cards);
  const changedTown = Boolean(recent && recent.town_id !== scope.townId);
  const unknownNamedMenu = kind === "menu" && !exactAction && !named.length &&
    /(?:\b[\p{L}\p{N}]+['’]s\s+(?:menu|prices)|\bmenu (?:for|at|of) (?!it\b|that\b|the\b)\S)/iu.test(prompt);
  if (changedTown || unknownNamedMenu || (named.length && !references.some((ref) => outletKey(ref) === cardKey(named[0])))) {
    intent.budgetMaxRm = plan.baseIntent.budgetMaxRm;
    intent.filter = kind === "facilities" ? {} : plan.baseIntent.filter;
    observed.outletRequirements = intent.filter;
  }
  if (unknownNamedMenu) {
    plan.recent = undefined;
    return null;
  }
  const candidates = new Set(references.map(outletKey));
  const matching = exactAction
    ? scope.cards.filter((card) => cardKey(card) === outletKey(exactAction.outlet))
    : named.length ? named : scope.cards.filter((card) => candidates.has(cardKey(card)));
  const needsOutlet = Boolean(exactAction) || ["menu", "opening", "facilities"].includes(kind) ||
    plan.targetProducts || (recent?.focused_outlet === true && !changedTown && kind !== "other");

  if ((needsOutlet || kind === "other") && matching.length > 1) {
    observed.conversationAnswer = { kind: "ambiguous" };
    tools.observeConversationChoices(matching);
    return result(matching.slice(0, 4));
  }
  if (needsOutlet && matching.length === 0) {
    if (exactAction || candidates.size) {
      observed.conversationAnswer = { kind: "stale" };
      return result();
    }
    // Older clients and new named requests still have the normal discovery agent
    // when bounded town discovery has no exact name match.
    return null;
  }

  const query = plan.query ?? (changedTown ? undefined : recent?.query);
  if (kind === "cheaper") {
    const keys = new Set(references.filter((ref) => ref.product_id).map((ref) => outletKey(ref) + "::" + ref.product_id));
    const prices = scope.products.filter((p) => p.is_available &&
      keys.has(p.merchant_id + "::" + p.outlet_id + "::" + p.id)).map((p) => p.price_sen);
    const limitSen = Math.min(...prices, Math.round((recent?.budget_max_rm ?? Infinity) * 100));
    if (limitSen <= 1 || !Number.isFinite(limitSen)) return result();
    intent.budgetMaxRm = Math.min(intent.budgetMaxRm ?? Infinity, (limitSen - 1) / 100);
  }
  if (needsOutlet) {
    const target = matching[0];
    observed.conversationAnswer = {
      kind: kind === "opening" || kind === "facilities" || kind === "menu" ? kind : "products",
      futureOpening: plan.futureOpening,
    };
    const catalog = await invoke("get_merchant_catalog", {
      merchant_id: target.merchant.id,
      outlet_id: target.outlet.id,
      limit: kind === "opening" || kind === "facilities" ? 1 : 6,
      ...(["products", "cheaper", "budget"].includes(kind) && query ? { query } : {}),
    });
    if (!catalog.found) {
      if (catalog.tool_call_limit_reached) {
        observed.catalogErrors.push("conversation_tool_limit_reached");
      } else if (!observed.catalogErrors.length && !hasOutletRequirements(intent.filter)) {
        observed.conversationAnswer = { kind: "stale" };
      }
      return result();
    }
    const refreshed = observed.merchantsByOutletKey.get(cardKey(target))!;
    if (kind === "facilities") {
      const question = hasOutletRequirements(plan.facilityQuestion)
        ? plan.facilityQuestion : { anyFacilityGroups: [["public_parking", "accessible_parking"] as const].map((group) => [...group]) };
      observed.conversationAnswer.facilityConfirmed =
        filterMerchantCardsByAccessibilityAndFacilities([refreshed], question).length === 1;
    }
    return result([refreshed], !["opening", "facilities"].includes(kind));
  }

  if (kind === "other") {
    await invoke("search_merchants", { query, exclude_merchant_ids: [...new Set(references.map((ref) => ref.merchant_id))] });
    return result([...observed.merchantsByOutletKey.values()].slice(0, 4));
  }
  await invoke("search_products", { query, limit: 6 });
  return result([], true);
}
