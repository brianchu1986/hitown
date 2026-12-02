// ============================================================================
// Hi!Town HT-AI01 Shared AI Discovery Contracts & HT-AI02 Voice Hook Types
// Safe for both client and server imports (contains zero secrets or SDK imports).
// ============================================================================

import type { FulfillmentMode, Locale, TownStatus } from "@/types/hitown";

export type AiProviderName = "deepseek" | "openai";

export interface AiConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiPersonalizationHints {
  favouriteMerchantIds?: string[];
  favouriteProductIds?: string[];
  recentOutletIds?: string[];
}

export interface AiDiscoveryRequest {
  prompt: string;
  townId: string;
  locale: Locale;
  budgetMaxRm?: number | null;
  history?: AiConversationTurn[];
  personalizationContext?: AiPersonalizationHints;
}

export interface AiMerchantRecommendation {
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  merchant_name: string;
  outlet_name: string;
  area_label: string;
  category_name: string;
  is_open: boolean;
  accepting_inquiries: boolean;
  operating_hours_text: string;
  fulfillment_modes: FulfillmentMode[];
  highlight_price_sen: number;
  product_count: number;
  cover_image_url: string;
  href: string;
  reason: string;
}

export interface AiProductRecommendation {
  product_id: string;
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  name: string;
  merchant_name: string;
  outlet_name: string;
  price_sen: number;
  image_url: string;
  is_open: boolean;
  accepting_inquiries: boolean;
  is_available: boolean;
  fulfillment_modes: FulfillmentMode[];
  href: string;
  reason: string;
}

export interface AiBudgetSummary {
  budget_rm: number;
  estimated_total_sen: number;
  party_size: number | null;
  note: string;
  /** Always true: distinguishes AI meal budget estimates from confirmed merchant quotes. */
  is_estimate: true;
}

export interface AiDiscoverySuccessResponse {
  ok: true;
  provider: AiProviderName;
  model: string;
  reply: string;
  town_id: string;
  town_status: TownStatus;
  merchants: AiMerchantRecommendation[];
  products: AiProductRecommendation[];
  budget_summary: AiBudgetSummary | null;
  follow_up_suggestions: string[];
  data_notes: string[];
  grounded: true;
  tools_used: string[];
}

export type AiDiscoveryErrorCode =
  | "VALIDATION_ERROR"
  | "AUTH_REQUIRED"
  | "ANONYMOUS_NOT_ALLOWED"
  | "AI_DISABLED"
  | "RATE_LIMIT_EXCEEDED"
  | "QUOTA_EXCEEDED"
  | "CONCURRENCY_LIMIT"
  | "AI_QUOTA_UNAVAILABLE"
  | "AI_NOT_CONFIGURED"
  | "AI_PROVIDER_ERROR"
  | "AI_TIMEOUT"
  | "REQUEST_ABORTED"
  | "REQUEST_REPLAY_BLOCKED";

export interface AiDiscoveryErrorResponse {
  ok: false;
  error: {
    code: AiDiscoveryErrorCode;
    message: string;
    retryable: boolean;
    retryAfterSeconds?: number;
    limitReason?: string;
    provider?: AiProviderName;
  };
}

export type AiDiscoveryResponse = AiDiscoverySuccessResponse | AiDiscoveryErrorResponse;

// ============================================================================
// HT-AI02 Forward Extension Interface (Voice Search Hook — UI button NOT rendered in HT-AI01)
// ============================================================================

export interface AiVoiceTranscriptEvent {
  transcript: string;
  locale: Locale;
  isFinal: boolean;
}

export interface AiVoiceSearchAdapter {
  readonly supported: boolean;
  startListening: (options: {
    locale: Locale;
    onTranscript: (event: AiVoiceTranscriptEvent) => void;
    onError?: (message: string) => void;
  }) => void;
  stopListening: () => void;
}
