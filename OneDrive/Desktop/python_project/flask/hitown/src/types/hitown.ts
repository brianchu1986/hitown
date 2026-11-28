export type Locale = "en" | "bm" | "zh";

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
  | "PRICE_CHANGED"
  | "ITEM_UNAVAILABLE"
  | "MERCHANT_NOT_ACCEPTING"
  | "OUTLET_CLOSED"
  | "INVALID_OPTIONS"
  | "RATE_LIMIT_EXCEEDED"
  | "DELIVERY_TIMEOUT"
  | "UNAUTHORIZED_TOKEN"
  | "INQUIRY_NOT_FOUND"
  | "VALIDATION_ERROR"
  | "INTERNAL_ERROR";

export interface Town {
  id: string;
  name: LocalizedText;
  state: string;
  is_active: boolean;
  is_coming_soon: boolean;
  sort_order: number;
}

export interface Category {
  id: string;
  name: LocalizedText;
  icon_key: "coffee" | "croissant" | "utensils" | "apple" | "sparkles";
  accent_color: string;
  sort_order: number;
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

export interface Outlet {
  id: string;
  merchant_id: string;
  town_id: string;
  outlet_name: string;
  address_line: string;
  area_label: string;
  is_open: boolean;
  accepting_inquiries: boolean;
  fulfillment_modes: FulfillmentMode[];
  delivery_fee_type: DeliveryFeeType;
  delivery_note: LocalizedText;
  operating_hours_text: string;
  prep_time_label: string;
  contact_channels: ContactChannels;
  is_active: boolean;
}

export interface MerchantOutletCard {
  merchant: Merchant;
  outlet: Outlet;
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
  quantity: number;
  selected_options: SelectedOptionSnapshot[];
  line_subtotal_sen: number;
  item_note?: string;
}

export interface InquiryRecord {
  hitown_inquiry_id: string;
  niaga_inquiry_id?: string | null;
  idempotency_key: string;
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
