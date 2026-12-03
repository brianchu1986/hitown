export type Locale = "en" | "bm" | "zh";

export type OpenApiLanguage = "en" | "ms" | "zh";

export interface LocalizedText {
  en: string;
  bm: string;
  zh: string;
}

export type FulfillmentMode = "self_pickup" | "merchant_delivery";

export type DeliveryFeeType = "merchant_quote" | "not_applicable";

export type DeliveryState =
  | "pending_delivery"
  | "delivery_uncertain"
  | "delivered"
  | "delivery_failed"
  | "requires_review";

export type MerchantInquiryStatus =
  | "submitted"
  | "contacted"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "expired";

export type NiagaErrorCode =
  | "INVALID_REQUEST"
  | "INVALID_AUTHENTICATION"
  | "INVALID_SIGNATURE"
  | "REQUEST_EXPIRED"
  | "MERCHANT_NOT_FOUND"
  | "OUTLET_NOT_FOUND"
  | "INQUIRY_NOT_FOUND"
  | "EVENT_NOT_FOUND"
  | "REPLAY_DETECTED"
  | "PRICE_CHANGED"
  | "ITEM_UNAVAILABLE"
  | "MERCHANT_NOT_ACCEPTING"
  | "IDEMPOTENCY_CONFLICT"
  | "CATALOG_CHANGED"
  | "EVENT_CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INVALID_PHONE"
  | "INVALID_PRODUCT_OPTION"
  | "UNSUPPORTED_FULFILLMENT"
  | "INVALID_PICKUP_TIME"
  | "INQUIRY_STALE"
  | "RATE_LIMIT_EXCEEDED"
  | "INTEGRATION_DISABLED"
  | "TEMPORARILY_UNAVAILABLE"
  | "OUTLET_CLOSED"
  | "INVALID_OPTIONS"
  | "DELIVERY_TIMEOUT"
  | "UNAUTHORIZED_TOKEN"
  | "VALIDATION_ERROR"
  | "INTERNAL_ERROR";

export interface V11ErrorDetail {
  field?: string;
  issue?: string;
  item_id?: string;
  group_id?: string;
  previous_price_sen?: number;
  current_price_sen?: number;
  fulfillment_modes?: FulfillmentMode[];
}

export interface V11ErrorEnvelope {
  error: {
    code: NiagaErrorCode | string;
    message: string;
    retryable: boolean;
    details?: V11ErrorDetail[];
  };
  request_id: string;
}

export type TownStatus = "active" | "coming_soon" | "suspended";

export interface MalaysiaState {
  code: string;
  slug: string;
  name: LocalizedText;
  region: "peninsular" | "sabah_sarawak" | "federal_territory";
  is_federal_territory: boolean;
  sort_order: number;
}

export interface Town {
  id: string;
  name: LocalizedText;
  state: string;
  state_code: string;
  state_slug: string;
  status: TownStatus;
  is_active: boolean;
  is_coming_soon: boolean;
  sort_order: number;
  district?: string | null;
  aliases?: string[];
  postcodes?: string[];
  center_lat?: number | null;
  center_lng?: number | null;
}

export interface Category {
  id: string;
  name: LocalizedText;
  icon_key: string;
  accent_color: string;
  sort_order: number;
  is_active?: boolean;
}

export interface MarketplaceFreePlanOffer {
  verified: true;
  plan_name: string;
  monthly_fee_sen: 0;
  max_active_outlets: number;
  includes_product_management: boolean;
  includes_cashier: boolean;
  includes_direct_ordering?: boolean;
  commission_rate_pct: 0;
  summary?: LocalizedText;
}

export interface TownCompatibilityEntry {
  town_id: string | null;
  postal_parent_id: string | null;
}

export interface MarketplaceCompatibility {
  town_ids: Record<string, TownCompatibilityEntry>;
  category_ids: Record<string, string>;
}

export interface MarketplaceConfigSnapshot {
  schema_version?: number;
  config_version: string;
  source: "niaga_live" | "supabase_cache" | "authoritative_expired" | "baseline_fallback";
  authoritative: boolean;
  is_expired?: boolean;
  etag: string | null;
  updated_at: string;
  last_validated_at: string;
  states: MalaysiaState[];
  towns: Town[];
  categories: Category[];
  /** Full authoritative category registry including deactivated categories (for FK-safe sync) */
  all_categories?: Category[];
  free_plan_offer?: MarketplaceFreePlanOffer | null;
  compatibility?: MarketplaceCompatibility | null;
}

export interface ContactChannels {
  whatsapp_e164?: string;
  phone_e164?: string;
  preferred?: "whatsapp" | "phone";
}

export interface Merchant {
  id: string;
  slug: string;
  merchant_name: string;
  tagline: LocalizedText;
  description: LocalizedText;
  category_id: string;
  logo_url?: string | null;
  cover_image_url: string;
  is_featured: boolean;
  is_active: boolean;
}

export interface OutletCoordinates {
  latitude: number;
  longitude: number;
}

export type OutletLocationSource = "merchant_declared" | "independently_verified" | null;

export type OutletLocationVerificationStatus =
  | "unverified"
  | "merchant_declared"
  | "independently_verified";

export interface OutletLocation {
  public_address: string | null;
  coordinates: OutletCoordinates | null;
  verification_status: OutletLocationVerificationStatus;
  source: OutletLocationSource;
  last_verified_at: string | null;
}

export type OutletAccessibilityStatus = "yes" | "no" | "unknown";

export interface OutletAccessibilityAssertion {
  status: OutletAccessibilityStatus;
  source: OutletLocationSource;
  last_verified_at: string | null;
}

export type OutletAccessibilityKey =
  | "wheelchair_accessible_entrance"
  | "wheelchair_accessible_seating"
  | "accessible_toilet"
  | "step_free_access"
  | "oku_parking"
  | "family_friendly_facilities"
  | "baby_changing_facilities";

export type OutletAccessibility = Record<OutletAccessibilityKey, OutletAccessibilityAssertion>;

export type OutletNearbyFacilityType =
  | "onsite_surau"
  | "nearby_surau"
  | "public_parking"
  | "accessible_parking"
  | "nearby_public_toilets";

export interface OutletNearbyFacility {
  type: OutletNearbyFacilityType;
  name: string;
  coordinates: OutletCoordinates | null;
  source: OutletLocationSource;
  last_verified_at: string | null;
}

export interface Outlet {
  id: string;
  merchant_id: string;
  town_id: string;
  outlet_name: string;
  address_line: string;
  area_label: string;
  is_open: boolean;
  accepting_inquiries: boolean;
  next_open_at?: string | null;
  catalog_version: string;
  fulfillment_modes: FulfillmentMode[];
  delivery_fee_type: DeliveryFeeType;
  delivery_note: LocalizedText;
  operating_hours_text: string;
  prep_time_label: string;
  contact_channels: ContactChannels;
  location?: OutletLocation;
  accessibility?: OutletAccessibility;
  nearby_facilities?: OutletNearbyFacility[];
  is_active: boolean;
}

export interface MerchantOutletCard {
  merchant: Merchant;
  outlet: Outlet;
  category?: Category;
  product_count: number;
  highlight_price_sen: number;
}

export interface ProductOption {
  id: string;
  option_id: string;
  name: LocalizedText;
  price_delta_sen: number;
  is_available: boolean;
  sort_order: number;
}

export interface ProductOptionGroup {
  id: string;
  group_id: string;
  name: LocalizedText;
  min_selections: number;
  max_selections: number;
  included_choices?: number;
  extra_choice_price_sen?: number;
  is_available: boolean;
  sort_order: number;
  options: ProductOption[];
}

export interface Product {
  id: string;
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  category_id: string;
  catalog_section: string;
  name: LocalizedText;
  description: LocalizedText;
  price_sen: number;
  image_url: string;
  detail_image_url?: string | null;
  badge_label?: LocalizedText | null;
  is_popular: boolean;
  is_deal: boolean;
  deal_highlight?: LocalizedText | null;
  is_available: boolean;
  sort_order: number;
  option_groups: ProductOptionGroup[];
}

export interface ProductWithOutlet extends Product {
  merchant_name: string;
  outlet_name: string;
  area_label: string;
  fulfillment_modes: FulfillmentMode[];
  is_open: boolean;
  accepting_inquiries: boolean;
  catalog_version: string;
}

export interface SelectedOptionSnapshot {
  group_id: string;
  group_name: string;
  option_id: string;
  option_name: string;
  price_delta_sen: number;
}

export interface RequestCartItem {
  cart_line_id: string;
  product_id: string;
  product_name: LocalizedText;
  image_url: string;
  unit_price_sen: number;
  extra_choice_surcharge_sen?: number;
  quantity: number;
  selected_options: SelectedOptionSnapshot[];
  item_note?: string;
}

export interface RequestCart {
  merchant_id: string;
  merchant_name: string;
  outlet_id: string;
  outlet_name: string;
  town_id: string;
  catalog_version: string;
  fulfillment_modes: FulfillmentMode[];
  delivery_fee_type: DeliveryFeeType;
  delivery_note: LocalizedText;
  contact_channels: ContactChannels;
  items: RequestCartItem[];
}

export interface InquiryStatusHistoryEntry {
  status: MerchantInquiryStatus;
  status_version: number;
  source: "consumer_submit" | "niaga_sync" | "niaga_webhook" | "system_recovery";
  customer_visible_note?: string | null;
  recorded_at: string;
}

export interface InquiryItemRecord {
  product_id: string;
  product_name_snapshot: string;
  unit_price_sen: number;
  extra_choice_surcharge_sen?: number;
  quantity: number;
  selected_options: SelectedOptionSnapshot[];
  line_subtotal_sen: number;
  item_note?: string;
}

/**
 * Full internal server-side inquiry record (contains consumer PII — NEVER return directly from public status APIs).
 */
export interface InquiryRecord {
  hitown_inquiry_id: string;
  niaga_inquiry_id?: string | null;
  idempotency_key: string;
  catalog_version: string;
  issued_at: string;
  language: OpenApiLanguage;
  request_body_hash?: string | null;
  submission_body_raw?: string | null;
  submission_payload?: Record<string, unknown> | null;
  merchant_id: string;
  merchant_name: string;
  outlet_id: string;
  outlet_name: string;
  town_id: string;
  contact_channels: ContactChannels;
  customer_name: string;
  customer_phone_e164: string;
  fulfillment_mode: FulfillmentMode;
  preferred_pickup_time?: string | null;
  delivery_area_note?: string | null;
  customer_note?: string | null;
  estimated_subtotal_sen: number;
  currency: "MYR";
  pricing_status: "estimated";
  payment_handled_by: "merchant";
  delivery_fee_sen: null;
  privacy_notice_version: string;
  privacy_consented_at: string;
  marketing_opt_in: boolean;
  delivery_state: DeliveryState;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note?: string | null;
  last_error_code?: NiagaErrorCode | null;
  items: InquiryItemRecord[];
  status_history: InquiryStatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

/**
 * Sanitized inquiry status returned to consumers — strictly omits customer_name,
 * customer_phone_e164, customer_note, delivery_area_note, and private merchant notes.
 */
export interface PublicInquiryStatus {
  hitown_inquiry_id: string;
  niaga_inquiry_id?: string | null;
  merchant_id: string;
  merchant_name: string;
  outlet_id: string;
  outlet_name: string;
  town_id: string;
  contact_channels: ContactChannels;
  fulfillment_mode: FulfillmentMode;
  preferred_pickup_time?: string | null;
  estimated_subtotal_sen: number;
  currency: "MYR";
  pricing_status: "estimated";
  payment_handled_by: "merchant";
  delivery_fee_sen: null;
  delivery_state: DeliveryState;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note?: string | null;
  last_error_code?: NiagaErrorCode | null;
  items: InquiryItemRecord[];
  status_history: InquiryStatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface LocalGuestInquirySummary {
  hitown_inquiry_id: string;
  guest_access_token: string;
  merchant_name: string;
  outlet_name: string;
  estimated_subtotal_sen: number;
  item_count: number;
  fulfillment_mode: FulfillmentMode;
  delivery_state: DeliveryState;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  created_at: string;
  updated_at: string;
}

export interface EditorialCollection {
  id: string;
  town_id: string;
  eyebrow: LocalizedText;
  title: LocalizedText;
  subtitle: LocalizedText;
  image_url: string;
  cta_label: LocalizedText;
  target_href: string;
  spot_count: number;
}

export type EventCategory = "market" | "festival" | "workshop" | "community" | "other";

export type EventRankingTier =
  | "happening_now"
  | "today"
  | "tomorrow"
  | "this_weekend"
  | "coming_up_7d"
  | "upcoming"
  | "ended";

export type EventTimeframeFilter = "all" | "now" | "today" | "tomorrow" | "weekend" | "week";

export interface EventCoordinates {
  latitude: number;
  longitude: number;
}

export interface EventVenue {
  name: string;
  address: string;
  coordinates: EventCoordinates | null;
}

export interface EventContactChannels {
  phone: string | null;
  whatsapp: string | null;
}

export interface CommunityEvent {
  event_id: string;
  town_id: string;
  category: EventCategory;
  marketplace_category_id: "events_activities";
  title: LocalizedText;
  description: LocalizedText;
  venue: EventVenue;
  starts_at: string;
  ends_at: string;
  timezone: "Asia/Kuala_Lumpur";
  participation_fee_sen: number | null;
  currency: "MYR";
  organizer_name: string;
  cover_image_url: string | null;
  contact_channels: EventContactChannels;
  accessibility: LocalizedText | null;
  nearby_facilities: LocalizedText | null;
  publication_revision: number;
  published_at: string;
}

export interface RankedCommunityEvent extends CommunityEvent {
  ranking_tier: EventRankingTier;
  ranking_priority: number;
  is_ongoing: boolean;
  is_multi_day: boolean;
}
