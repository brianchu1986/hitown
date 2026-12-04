// ============================================================================
// Hi!Town HT-AI01 Shared AI Discovery Contracts & HT-AI02 Voice Hook Types
// Safe for both client and server imports (contains zero secrets or SDK imports).
// ============================================================================

import type { FulfillmentMode, Locale, OutletAccessibilityKey, OutletCoordinates, OutletNearbyFacilityType, TownStatus } from "@/types/hitown";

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

export interface AiOutletReference {
  merchant_id: string;
  outlet_id: string;
  product_id?: string;
}

export interface AiConversationContext {
  town_id: string;
  selected_town_id?: string;
  topic: "catalog" | "events";
  outlets: AiOutletReference[];
  event_ids: string[];
  query?: string;
  product_query?: string | null;
  focused_outlet?: boolean;
  budget_max_rm?: number;
  accessibility?: readonly OutletAccessibilityKey[];
  facilities?: readonly OutletNearbyFacilityType[];
  facility_groups?: readonly (readonly OutletNearbyFacilityType[])[];
  accessible_parking?: boolean;
}

export type AiFollowUpAction =
  | { type: "view_merchant_catalog" | "check_outlet_facilities"; town_id: string; outlet: AiOutletReference }
  | { type: "view_event_details"; town_id: string; event_id: string }
  | { type: "refine_event_date"; town_id: string; timeframe: "tomorrow" };

export interface AiFollowUpSuggestion {
  label: string;
  action: AiFollowUpAction;
}

export interface AiDiscoveryRequest {
  prompt: string;
  townId: string;
  locale: Locale;
  budgetMaxRm?: number | null;
  history?: AiConversationTurn[];
  conversationContext?: AiConversationContext;
  followUpAction?: AiFollowUpAction;
  personalizationContext?: AiPersonalizationHints;
}

export interface AiOutletEvidence {
  outlet_coordinates?: OutletCoordinates | null;
  evidence?: string[];
}

export interface AiEventRecommendation {
  event_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  venue: string;
  organizer_name: string;
  participation_fee_sen: number | null;
  cover_image_url: string | null;
  href: string;
  reason: string;
}

export interface AiMerchantRecommendation extends AiOutletEvidence {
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

export interface AiProductRecommendation extends AiOutletEvidence {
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
  events?: AiEventRecommendation[];
  nearby?: boolean;
  budget_summary: AiBudgetSummary | null;
  follow_up_suggestions: string[];
  follow_up_actions?: AiFollowUpSuggestion[];
  conversation_context?: AiConversationContext;
  full_menu?: { href: string; label: string };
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
  | "DIRECT_QUOTA_EXCEEDED"
  | "CONCURRENCY_LIMIT"
  | "AI_QUOTA_UNAVAILABLE"
  | "AI_NOT_CONFIGURED"
  | "AI_MODEL_PAUSED"
  | "AI_SETTINGS_CHANGED"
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
// HT-AI02 Modular Voice Interaction Interfaces (SpeechRecognition + SpeechSynthesis)
// Designed cleanly for progressive enhancement & future HT-AI04 extension without
// bundling realtime audio or WebRTC infrastructure.
// ============================================================================

export type AiVoiceErrorCode =
  | "unsupported"
  | "permission_denied"
  | "no_microphone"
  | "microphone_timeout"
  | "no_speech"
  | "no_sound"
  | "sound_without_speech"
  | "no_transcript"
  | "recognition_unavailable"
  | "capture_busy"
  | "meter_unavailable"
  | "timeout"
  | "network"
  | "language_not_supported"
  | "cancelled"
  | "interrupted"
  | "unknown";

export type AiVoiceEndReason = "completed" | "cancelled" | "timeout" | "error";
export type AiVoicePhase = "connecting" | "microphone_ready" | "listening" | "sound" | "speech" | "processing";

export interface AiMicrophoneInput {
  deviceId: string;
  label: string;
}

export interface AiVoiceTranscriptEvent {
  transcript: string;
  locale: Locale;
  bcp47Lang?: string;
  isFinal: boolean;
}

export interface AiVoiceRecognitionOptions {
  locale: Locale;
  langTag?: string;
  timeoutMs?: number;
  deviceId?: string;
  onTranscript: (event: AiVoiceTranscriptEvent) => void;
  onStart?: () => void;
  onPhase?: (phase: AiVoicePhase) => void;
  onLevel?: (level: number) => void;
  onMeterUnavailable?: () => void;
  onDevices?: (devices: AiMicrophoneInput[]) => void;
  onEnd?: (reason: AiVoiceEndReason) => void;
  onError?: (errorCode: AiVoiceErrorCode) => void;
}

export interface AiVoiceSearchAdapter {
  readonly supported: boolean;
  readonly supportsTrackInput?: boolean;
  startListening: (options: AiVoiceRecognitionOptions) => void;
  stopListening: () => void;
  cancelListening?: () => void;
}

export type AiSpeechPlaybackErrorCode =
  | "unsupported"
  | "no_matching_voice"
  | "interrupted"
  | "error";

export interface AiSpeechSynthesisAdapter {
  readonly supported: boolean;
  hasVoiceForLocale: (locale: Locale) => boolean;
  subscribeVoicesChanged?: (listener: () => void) => () => void;
  speak: (options: {
    text: string;
    locale: Locale;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (code: AiSpeechPlaybackErrorCode) => void;
  }) => boolean;
  stop: () => void;
}
