import type { ProductOptionGroup, RequestCartItem, SelectedOptionSnapshot } from "@/types/hitown";

/**
 * Computes extra choice surcharge (in integer MYR sen) when selections in an option group
 * exceed `included_choices` and `extra_choice_price_sen > 0` (per Niaga AI OpenAPI v1.1).
 */
export function computeExtraChoiceSurchargeSen(
  optionGroups: ProductOptionGroup[],
  selectedOptions: SelectedOptionSnapshot[]
): number {
  let surcharge = 0;
  for (const group of optionGroups) {
    const extraPrice = group.extra_choice_price_sen ?? 0;
    if (extraPrice <= 0) continue;
    const included = group.included_choices ?? 0;
    const selectedCount = selectedOptions.filter((o) => o.group_id === group.group_id).length;
    if (selectedCount > included) {
      surcharge += (selectedCount - included) * extraPrice;
    }
  }
  return surcharge;
}

/**
 * Computes line subtotal in integer MYR sen.
 */
export function computeCartItemLineTotalSen(item: RequestCartItem): number {
  const optionsDelta = item.selected_options.reduce((sum, o) => sum + o.price_delta_sen, 0);
  const extraSurcharge = item.extra_choice_surcharge_sen ?? 0;
  return Math.max(0, (item.unit_price_sen + optionsDelta + extraSurcharge) * item.quantity);
}

/**
 * Normalizes town IDs to Niaga AI OpenAPI registry format (`^[a-z0-9]+(?:_[a-z0-9]+)*$`).
 * Maps legacy hyphenated values like `batu-pahat` -> `batu_pahat`.
 */
export function normalizeTownId(raw?: string | null): string {
  const cleaned = (raw || "batu_pahat")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_")
    .replace(/[^a-z0-9_]/g, "");
  return /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(cleaned) ? cleaned : "batu_pahat";
}
