import type {
  DeliveryState,
  Locale,
  LocalizedText,
  MerchantInquiryStatus,
  NiagaErrorCode,
} from "@/types/hitown";

export const PRIVACY_NOTICE_VERSION = "2026-11-v1";

export function pickLocalized(text: LocalizedText | null | undefined, locale: Locale): string {
  if (!text) return "";
  return text[locale] || text.en;
}

export function formatMYR(priceSen: number): string {
  const safe = Number.isFinite(priceSen) ? Math.max(0, Math.round(priceSen)) : 0;
  return `RM ${(safe / 100).toFixed(2)}`;
}

export interface Dictionary {
  tagline: string;
  nav: {
    home: string;
    explore: string;
    deals: string;
    requests: string;
    me: string;
  };
  common: {
    comingSoon: string;
    liveNow: string;
    open: string;
    preOrder: string;
    closed: string;
    notAccepting: string;
    selfPickup: string;
    merchantDelivery: string;
    viewAll: string;
    add: string;
    added: string;
    customize: string;
    optional: string;
    required: string;
    soldOut: string;
    back: string;
    refresh: string;
    selectTown: string;
    selectTownSubtitle: string;
    items: string;
    item: string;
    estimatedSubtotal: string;
    merchantQuotedFee: string;
    clear: string;
  };
  home: {
    greetingPrefix: string;
    searchPlaceholder: string;
    categoriesTitle: string;
    explorerBadgeTitle: string;
    explorerProgressLabel: (visited: number, goal: number) => string;
    explorerSubtitle: string;
    explorerCompleted: string;
    editorialSectionTitle: string;
    popularTitle: string;
    popularSubtitle: string;
    shopsTitle: string;
    shopsSubtitle: string;
    comingSoonTownTitle: string;
    comingSoonTownBody: string;
    switchToBatuPahat: string;
    liveEmptyTownTitle: string;
    liveEmptyTownBody: string;
    liveEmptyRefreshCta: string;
  };
  explore: {
    title: string;
    subtitle: string;
    productsTab: string;
    shopsTab: string;
    allCategories: string;
    allFulfillment: string;
    searchPlaceholder: string;
    noResultsTitle: string;
    noResultsBody: string;
    resetFilters: string;
  };
  deals: {
    title: string;
    subtitle: string;
    townPicksBadge: string;
    featuredPicksTitle: string;
    neighborhoodHighlights: string;
    addToRequest: string;
  };
  outlet: {
    operatingHours: string;
    prepTime: string;
    fulfillmentModes: string;
    deliveryPolicyLabel: string;
    reviewRequest: string;
    addToRequest: string;
    itemNoteLabel: string;
    itemNotePlaceholder: string;
    chooseUpTo: (max: number) => string;
    chooseExact: (min: number) => string;
    switchOutletTitle: string;
    switchOutletBody: (currentOutlet: string, nextOutlet: string) => string;
    switchOutletConfirm: string;
    switchOutletCancel: string;
    preOrderBanner: string;
    closedBanner: string;
  };
  requestNew: {
    title: string;
    emptyTitle: string;
    emptyBody: string;
    browseTown: string;
    yourItems: string;
    subtotalDisclaimer: string;
    fulfillmentTitle: string;
    pickupOptionTitle: string;
    pickupOptionDesc: string;
    pickupTimeLabel: string;
    pickupTimePlaceholder: string;
    deliveryOptionTitle: string;
    deliveryOptionDesc: string;
    deliveryFeeLabel: string;
    deliveryFeeQuoteValue: string;
    deliveryAreaLabel: string;
    deliveryAreaPlaceholder: string;
    contactTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    phoneLabel: string;
    phonePlaceholder: string;
    phoneHint: string;
    noteLabel: string;
    notePlaceholder: string;
    pdpaTitle: string;
    pdpaConsentText: (outletName: string) => string;
    pdpaVersionTag: string;
    marketingOptInText: string;
    submitCta: string;
    submittingCta: string;
    noOnlinePaymentNote: string;
    validationName: string;
    validationPhone: string;
    validationPdpa: string;
    validationDeliveryArea: string;
  };
  requests: {
    title: string;
    subtitle: string;
    emptyTitle: string;
    emptyBody: string;
    discoverButton: string;
    localHistoryNote: string;
    detailTitle: string;
    inquiryRef: string;
    statusVersionLabel: string;
    timelineTitle: string;
    merchantNoteTitle: string;
    directContactTitle: string;
    directContactHint: string;
    whatsappCta: string;
    callCta: string;
    cancelPolicyNote: string;
    copySecureLink: string;
    copiedSecureLink: string;
    missingTokenTitle: string;
    missingTokenBody: string;
    checkStatusCta: string;
    itemsRequested: string;
    simulateProgressDev: string;
  };
  me: {
    title: string;
    subtitle: string;
    townPrefTitle: string;
    languageTitle: string;
    guestSessionTitle: string;
    guestSessionDesc: string;
    savedRequestsCount: (count: number) => string;
    clearHistoryCta: string;
    clearHistoryDone: string;
    privacyTitle: string;
    privacyBody: string;
    aboutTitle: string;
    aboutBody: string;
  };
  deliveryStates: Record<DeliveryState, { label: string; description: string }>;
  merchantStatuses: Record<MerchantInquiryStatus, { label: string; description: string }>;
  errors: Record<NiagaErrorCode, string>;
}

const en: Dictionary = {
  tagline: "Shop Local. Live Local.",
  nav: {
    home: "Home",
    explore: "Explore",
    deals: "Deals",
    requests: "Requests",
    me: "Me",
  },
  common: {
    comingSoon: "Coming Soon",
    liveNow: "Live",
    open: "Open",
    preOrder: "Pre-order",
    closed: "Closed",
    notAccepting: "Paused",
    selfPickup: "Self-Pickup",
    merchantDelivery: "Merchant Delivery",
    viewAll: "See all",
    add: "Add",
    added: "Added",
    customize: "Options",
    optional: "Optional",
    required: "Required",
    soldOut: "Unavailable",
    back: "Back",
    refresh: "Refresh",
    selectTown: "Choose your town",
    selectTownSubtitle: "Hi!Town starts in Batu Pahat and is expanding across Johor.",
    items: "items",
    item: "item",
    estimatedSubtotal: "Estimated Subtotal",
    merchantQuotedFee: "Quoted by merchant",
    clear: "Clear",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "Craving kopi, toast, or fresh bakes?",
    categoriesTitle: "Explore by craving",
    explorerBadgeTitle: "Town Explorer",
    explorerProgressLabel: (visited, goal) => `Discover ${visited} of ${goal} local spots`,
    explorerSubtitle: "Tap into neighborhood shops & stalls to collect your Batu Pahat badge.",
    explorerCompleted: "Neighborhood Pro! You explored 5 Batu Pahat favorites.",
    editorialSectionTitle: "Neighborhood Stories",
    popularTitle: "Popular Near You Today",
    popularSubtitle: "Tap + to build a quick request for pickup or local delivery",
    shopsTitle: "Shops in Town",
    shopsSubtitle: "Trusted neighborhood kitchens, bakeries & makers",
    comingSoonTownTitle: "We're warming up the kopi here soon!",
    comingSoonTownBody:
      "Local shops in this Johor town are onboarding onto Hi!Town soon. Explore Batu Pahat while we get ready.",
    switchToBatuPahat: "Explore Batu Pahat Now",
    liveEmptyTownTitle: "Local shops are opting in soon!",
    liveEmptyTownBody:
      "Hi!Town is live and connected in Batu Pahat. No neighborhood shops have published their live menu yet—check back shortly!",
    liveEmptyRefreshCta: "Refresh Live Shops",
  },
  explore: {
    title: "Explore Town",
    subtitle: "Browse dishes, fresh produce, and neighborhood shops",
    productsTab: "Products",
    shopsTab: "Shops",
    allCategories: "All",
    allFulfillment: "Any fulfillment",
    searchPlaceholder: "Search kopi, mee rebus, bakery...",
    noResultsTitle: "No local matches yet",
    noResultsBody: "Try clearing a filter or searching another craving.",
    resetFilters: "Reset filters",
  },
  deals: {
    title: "Town Picks & Deals",
    subtitle: "Handpicked local bundles and morning favorites around Batu Pahat",
    townPicksBadge: "Local Highlight",
    featuredPicksTitle: "Today's Neighborhood Picks",
    neighborhoodHighlights: "Why locals love these spots",
    addToRequest: "Add to Request",
  },
  outlet: {
    operatingHours: "Hours",
    prepTime: "Est. prep",
    fulfillmentModes: "Fulfillment",
    deliveryPolicyLabel: "Delivery note",
    reviewRequest: "Review Request",
    addToRequest: "Add to Request",
    itemNoteLabel: "Note for merchant (optional)",
    itemNotePlaceholder: "e.g. Less sweet, slice bread, extra sambal...",
    chooseUpTo: (max) => `Select up to ${max}`,
    chooseExact: (min) => `Choose ${min}`,
    switchOutletTitle: "Start a request with a new shop?",
    switchOutletBody: (currentOutlet, nextOutlet) =>
      `Each Hi!Town request goes directly to one outlet. Replace your items from ${currentOutlet} with ${nextOutlet}?`,
    switchOutletConfirm: "Start new request",
    switchOutletCancel: "Keep current",
    preOrderBanner:
      "Shop is currently closed, but accepting pre-order requests for their next open session.",
    closedBanner: "This outlet is currently paused and not accepting new requests right now.",
  },
  requestNew: {
    title: "Review Your Request",
    emptyTitle: "Your request list is empty",
    emptyBody: "Pick a few local treats from any Batu Pahat outlet to send an inquiry.",
    browseTown: "Explore Batu Pahat",
    yourItems: "Selected Items",
    subtotalDisclaimer:
      "Estimated subtotal — final price, payment & delivery arranged directly with the merchant.",
    fulfillmentTitle: "How would you like to get it?",
    pickupOptionTitle: "Self-Pickup",
    pickupOptionDesc: "Collect directly from the shop counter",
    pickupTimeLabel: "Preferred pickup time (optional)",
    pickupTimePlaceholder: "e.g. Today 10:30 AM",
    deliveryOptionTitle: "Merchant Delivery",
    deliveryOptionDesc: "Arranged by the shop's own rider; delivery fee quoted by merchant",
    deliveryFeeLabel: "Delivery Fee",
    deliveryFeeQuoteValue: "Quoted directly by merchant",
    deliveryAreaLabel: "Neighborhood / Delivery Area & Instructions",
    deliveryAreaPlaceholder: "e.g. Taman Bukit Pasir, near guardhouse — please WhatsApp on arrival",
    contactTitle: "Your Contact Details",
    nameLabel: "Your Name",
    namePlaceholder: "e.g. Mei Ling / Amir",
    phoneLabel: "WhatsApp / Mobile Number",
    phonePlaceholder: "+60123456789",
    phoneHint: "Malaysian format starting with +60 or 01x so the shop can reach you.",
    noteLabel: "Overall Note to Shop (optional)",
    notePlaceholder: "Any extra preference for the merchant...",
    pdpaTitle: "Privacy & PDPA Notice",
    pdpaConsentText: (outletName) =>
      `I agree to share my name, phone number, and request details with ${outletName} solely to coordinate this inquiry.`,
    pdpaVersionTag: `Privacy Notice ${PRIVACY_NOTICE_VERSION}`,
    marketingOptInText: "Optional: Tell me about new Batu Pahat shops & seasonal picks on Hi!Town.",
    submitCta: "Send Request to Shop",
    submittingCta: "Sending your request…",
    noOnlinePaymentNote: "No online payment needed here — pay the shop directly when confirmed.",
    validationName: "Please enter your name so the shop knows who to contact.",
    validationPhone: "Please enter a valid Malaysian mobile number (e.g. +60123456789 or 0123456789).",
    validationPdpa: "Please tick the privacy notice box to send your request to this shop.",
    validationDeliveryArea: "Please share your area or address note for merchant delivery.",
  },
  requests: {
    title: "My Requests",
    subtitle: "Track live merchant replies from this device",
    emptyTitle: "No requests sent yet",
    emptyBody: "Send your first local request to a Batu Pahat kopitiam, bakery, or fruit stall.",
    discoverButton: "Discover Local Spots",
    localHistoryNote: "Guest request access keys are stored privately on this device.",
    detailTitle: "Request Status",
    inquiryRef: "Reference",
    statusVersionLabel: "Status version",
    timelineTitle: "Live Updates",
    merchantNoteTitle: "Note from Merchant",
    directContactTitle: "Need to chat with the shop?",
    directContactHint:
      "Opening WhatsApp or calling connects you directly and does not change your inquiry status.",
    whatsappCta: "WhatsApp Shop",
    callCta: "Call Shop",
    cancelPolicyNote:
      "Need to modify or cancel this request? Please contact the merchant directly via WhatsApp or phone above.",
    copySecureLink: "Copy Private Tracking Link",
    copiedSecureLink: "Private link copied!",
    missingTokenTitle: "Private access link required",
    missingTokenBody:
      "For your privacy, guest requests can only be viewed using the private link saved on the device that submitted it.",
    checkStatusCta: "Refresh Status",
    itemsRequested: "Items in This Request",
    simulateProgressDev: "Demo: Simulate Merchant Update",
  },
  me: {
    title: "Me & Preferences",
    subtitle: "Personalize your town, language & guest session",
    townPrefTitle: "Preferred Town",
    languageTitle: "App Language",
    guestSessionTitle: "Guest Session History",
    guestSessionDesc:
      "Hi!Town works without mandatory sign-up. Your request access tokens stay safely on this browser.",
    savedRequestsCount: (count) => `${count} saved request${count === 1 ? "" : "s"} on this device`,
    clearHistoryCta: "Clear Local Guest History",
    clearHistoryDone: "Local guest history cleared.",
    privacyTitle: "Privacy Policy & PDPA",
    privacyBody:
      "Under Malaysia's PDPA (Notice 2026-11-v1), your contact details are shared only with the specific outlet you send an inquiry to. Hi!Town never sells your phone number or processes online card payments.",
    aboutTitle: "About Hi!Town",
    aboutBody:
      "Hi!Town connects Malaysian town communities with beloved neighborhood shops. Shop Local. Live Local.",
  },
  deliveryStates: {
    pending_delivery: {
      label: "Sending your request…",
      description: "We are delivering your inquiry to the shop right now.",
    },
    delivery_uncertain: {
      label: "Checking whether your request was received…",
      description: "Connection hiccupped—we're verifying receipt with the shop automatically.",
    },
    delivered: {
      label: "Request sent to merchant",
      description: "The outlet has received your inquiry and will reply soon.",
    },
    delivery_failed: {
      label: "Could not reach shop automatically",
      description: "You can tap WhatsApp or Call below to send your request directly.",
    },
    requires_review: {
      label: "Under quick check",
      description: "Our bridge is reviewing delivery for this request. Feel free to WhatsApp the shop.",
    },
  },
  merchantStatuses: {
    submitted: {
      label: "Submitted",
      description: "Waiting for the shop to review your request.",
    },
    contacted: {
      label: "Shop Reached Out",
      description: "The shop has reviewed your request and reached out to confirm details.",
    },
    confirmed: {
      label: "Confirmed",
      description: "Your items & timing are confirmed directly with the shop.",
    },
    completed: {
      label: "Completed",
      description: "Picked up or delivered—thanks for supporting local!",
    },
    cancelled: {
      label: "Cancelled",
      description: "This request was cancelled by the shop or per your chat.",
    },
    expired: {
      label: "Expired",
      description: "This request timed out before confirmation.",
    },
  },
  errors: {
    INVALID_REQUEST: "Please check your request details and try again.",
    INVALID_AUTHENTICATION: "Service authentication failed. Please try again shortly.",
    INVALID_SIGNATURE: "Request verification failed. Please try again shortly.",
    REQUEST_EXPIRED: "Your request took too long to reach the shop. Please try sending again.",
    MERCHANT_NOT_FOUND: "This merchant is currently unavailable on Hi!Town.",
    OUTLET_NOT_FOUND: "This outlet is currently unavailable on Hi!Town.",
    EVENT_CONFLICT: "A status update conflict occurred. Please refresh for the latest status.",
    INTEGRATION_DISABLED: "Live requests are temporarily paused. Please check back shortly.",
    PRICE_CHANGED:
      "One or more item prices were just updated by the shop. Please review the latest prices and resend.",
    ITEM_UNAVAILABLE:
      "Sorry, an item in your list just sold out at this outlet. Remove it or pick another favorite.",
    MERCHANT_NOT_ACCEPTING:
      "This shop has paused incoming requests for the moment. Try again shortly or call them directly.",
    CATALOG_CHANGED:
      "This shop just refreshed its menu. Please review your items and try sending again.",
    IDEMPOTENCY_CONFLICT:
      "This request reference was already used with different details. Please refresh and start a new request.",
    INVALID_PHONE:
      "Please enter a valid Malaysian mobile number (e.g. +60123456789).",
    INVALID_PRODUCT_OPTION:
      "One of your selected item options is no longer available. Please re-open the item and adjust your choices.",
    UNSUPPORTED_FULFILLMENT:
      "This outlet does not support the selected pickup or delivery option right now.",
    INVALID_PICKUP_TIME:
      "The requested pickup time isn't valid for this outlet's hours. Please pick another time.",
    INQUIRY_STALE:
      "This draft request timed out past 5 minutes. Please review your items and submit a fresh request.",
    PAYLOAD_TOO_LARGE:
      "Your request is too large to send. Please shorten notes or reduce the number of items.",
    UNSUPPORTED_MEDIA_TYPE:
      "Unsupported request format. Please refresh the page and try again.",
    OUTLET_CLOSED:
      "This outlet is closed right now and not taking pre-orders. Check their opening hours above.",
    INVALID_OPTIONS:
      "Some selected options are no longer available. Please re-open the item and adjust your choices.",
    RATE_LIMIT_EXCEEDED:
      "You've sent a few requests in a short time. Please pause a minute before sending another.",
    TEMPORARILY_UNAVAILABLE:
      "The service is temporarily busy. Please try again in a few moments.",
    REPLAY_DETECTED:
      "Duplicate security token detected. Please refresh and submit again.",
    DELIVERY_TIMEOUT:
      "The shop's connection took a little longer than expected. We're checking receipt now.",
    UNAUTHORIZED_TOKEN:
      "This private tracking link is invalid or expired. Please open it from the original device.",
    INQUIRY_NOT_FOUND: "We couldn't find this request. Double-check your private tracking link.",
    VALIDATION_ERROR: "Please check your contact details and selected items, then try again.",
    INTERNAL_ERROR: "Something went wrong on our side. Please try again in a moment.",
  },
};

const bm: Dictionary = {
  tagline: "Beli Lokal. Sokong Lokal.",
  nav: {
    home: "Utama",
    explore: "Teroka",
    deals: "Tawaran",
    requests: "Permintaan",
    me: "Saya",
  },
  common: {
    comingSoon: "Akan Datang",
    liveNow: "Aktif",
    open: "Buka",
    preOrder: "Pra-pesan",
    closed: "Tutup",
    notAccepting: "Dijeda",
    selfPickup: "Ambil Sendiri",
    merchantDelivery: "Penghantaran Kedai",
    viewAll: "Lihat semua",
    add: "Tambah",
    added: "Ditambah",
    customize: "Pilihan",
    optional: "Pilihan",
    required: "Wajib",
    soldOut: "Habis",
    back: "Kembali",
    refresh: "Muat Semula",
    selectTown: "Pilih bandar anda",
    selectTownSubtitle: "Hi!Town bermula di Batu Pahat dan bakal meluas ke seluruh Johor.",
    items: "item",
    item: "item",
    estimatedSubtotal: "Anggaran Jumlah",
    merchantQuotedFee: "Sebut harga peniaga",
    clear: "Kosongkan",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "Teringin kopi, roti bakar atau kuih segar?",
    categoriesTitle: "Teroka mengikut kategori",
    explorerBadgeTitle: "Peneroka Bandar",
    explorerProgressLabel: (visited, goal) => `Temui ${visited} daripada ${goal} kedai tempatan`,
    explorerSubtitle: "Lawati kedai kejiranan untuk kumpul lencana Batu Pahat anda.",
    explorerCompleted: "Juara Kejiranan! Anda telah meneroka 5 lokasi Batu Pahat.",
    editorialSectionTitle: "Kisah Kejiranan",
    popularTitle: "Popular Berhampiran Hari Ini",
    popularSubtitle: "Tekan + untuk bina permintaan ambil sendiri atau penghantaran",
    shopsTitle: "Kedai di Bandar",
    shopsSubtitle: "Kopitiam, bakeri & usahawan kejiranan dipercayai",
    comingSoonTownTitle: "Kami bakal hadir di bandar ini tidak lama lagi!",
    comingSoonTownBody:
      "Peniaga tempatan di bandar ini sedang mendaftar ke Hi!Town. Terokai Batu Pahat buat masa ini.",
    switchToBatuPahat: "Teroka Batu Pahat Sekarang",
    liveEmptyTownTitle: "Peniaga tempatan sedang menyertai!",
    liveEmptyTownBody:
      "Hi!Town kini disambungkan secara langsung di Batu Pahat. Belum ada kedai yang menerbitkan menu langsung mereka lagi—sila semak sebentar lagi!",
    liveEmptyRefreshCta: "Muat Semula Kedai Langsung",
  },
  explore: {
    title: "Teroka Bandar",
    subtitle: "Cari hidangan, buah segar dan kedai kejiranan",
    productsTab: "Produk",
    shopsTab: "Kedai",
    allCategories: "Semua",
    allFulfillment: "Semua cara",
    searchPlaceholder: "Cari kopi, mee rebus, bakeri...",
    noResultsTitle: "Tiada padanan ditemui",
    noResultsBody: "Cuba kosongkan penapis atau cari menu lain.",
    resetFilters: "Set semula penapis",
  },
  deals: {
    title: "Pilihan & Tawaran Bandar",
    subtitle: "Kombo tempatan dan kegemaran pagi sekitar Batu Pahat",
    townPicksBadge: "Sorotan Lokal",
    featuredPicksTitle: "Pilihan Kejiranan Hari Ini",
    neighborhoodHighlights: "Mengapa warga tempatan suka",
    addToRequest: "Tambah ke Permintaan",
  },
  outlet: {
    operatingHours: "Waktu Operasi",
    prepTime: "Anggaran sedia",
    fulfillmentModes: "Cara Terima",
    deliveryPolicyLabel: "Nota penghantaran",
    reviewRequest: "Semak Permintaan",
    addToRequest: "Tambah ke Permintaan",
    itemNoteLabel: "Nota untuk peniaga (pilihan)",
    itemNotePlaceholder: "cth. Kurang manis, hiris roti, lebih sambal...",
    chooseUpTo: (max) => `Pilih sehingga ${max}`,
    chooseExact: (min) => `Pilih ${min}`,
    switchOutletTitle: "Mulakan permintaan di kedai baru?",
    switchOutletBody: (currentOutlet, nextOutlet) =>
      `Setiap permintaan Hi!Town dihantar terus ke satu cawangan. Gantikan item dari ${currentOutlet} dengan ${nextOutlet}?`,
    switchOutletConfirm: "Mulakan baru",
    switchOutletCancel: "Kekalkan semasa",
    preOrderBanner:
      "Kedai sedang tutup, tetapi menerima permintaan pra-pesanan untuk sesi buka seterusnya.",
    closedBanner: "Cawangan ini dijeda sementara dan tidak menerima permintaan baru.",
  },
  requestNew: {
    title: "Semak Permintaan Anda",
    emptyTitle: "Senarai permintaan kosong",
    emptyBody: "Pilih beberapa hidangan tempatan dari mana-mana kedai di Batu Pahat.",
    browseTown: "Teroka Batu Pahat",
    yourItems: "Item Dipilih",
    subtotalDisclaimer:
      "Anggaran jumlah — harga akhir, bayaran & penghantaran diatur terus bersama peniaga.",
    fulfillmentTitle: "Bagaimana anda mahu menerimanya?",
    pickupOptionTitle: "Ambil Sendiri",
    pickupOptionDesc: "Ambil terus di kaunter kedai",
    pickupTimeLabel: "Masa ambil pilihan (pilihan)",
    pickupTimePlaceholder: "cth. Hari ini 10:30 pagi",
    deliveryOptionTitle: "Penghantaran Kedai",
    deliveryOptionDesc: "Diatur oleh penunggang kedai; caj penghantaran disebut harga oleh peniaga",
    deliveryFeeLabel: "Caj Penghantaran",
    deliveryFeeQuoteValue: "Disebut harga terus oleh peniaga",
    deliveryAreaLabel: "Kawasan Penghantaran & Arahan",
    deliveryAreaPlaceholder: "cth. Taman Bukit Pasir, dekat pondok pengawal — WhatsApp bila tiba",
    contactTitle: "Maklumat Perhubungan Anda",
    nameLabel: "Nama Anda",
    namePlaceholder: "cth. Aisyah / Amir",
    phoneLabel: "Nombor WhatsApp / Telefon",
    phonePlaceholder: "+60123456789",
    phoneHint: "Format Malaysia bermula dengan +60 atau 01x supaya peniaga mudah hubungi anda.",
    noteLabel: "Nota Keseluruhan ke Kedai (pilihan)",
    notePlaceholder: "Sebarang permintaan tambahan untuk peniaga...",
    pdpaTitle: "Notis Privasi & PDPA",
    pdpaConsentText: (outletName) =>
      `Saya bersetuju berkongsi nama, nombor telefon dan butiran permintaan dengan ${outletName} semata-mata untuk menyelaras pertanyaan ini.`,
    pdpaVersionTag: `Notis Privasi ${PRIVACY_NOTICE_VERSION}`,
    marketingOptInText: "Pilihan: Maklumkan saya tentang kedai baharu & pilihan bermusim Batu Pahat.",
    submitCta: "Hantar Permintaan ke Kedai",
    submittingCta: "Menghantar permintaan anda…",
    noOnlinePaymentNote: "Tiada bayaran dalam talian diperlukan — bayar terus kepada peniaga selepas disahkan.",
    validationName: "Sila masukkan nama anda supaya kedai tahu siapa untuk dihubungi.",
    validationPhone: "Sila masukkan nombor telefon Malaysia yang sah (cth. +60123456789 atau 0123456789).",
    validationPdpa: "Sila tandakan kotak notis privasi untuk menghantar permintaan anda.",
    validationDeliveryArea: "Sila nyatakan kawasan atau alamat penghantaran anda.",
  },
  requests: {
    title: "Permintaan Saya",
    subtitle: "Jejak balasan peniaga secara langsung dari peranti ini",
    emptyTitle: "Belum ada permintaan dihantar",
    emptyBody: "Hantar permintaan pertama anda ke kopitiam, bakeri atau gerai buah Batu Pahat.",
    discoverButton: "Teroka Kedai Lokal",
    localHistoryNote: "Kunci akses permintaan tetamu disimpan secara peribadi di peranti ini.",
    detailTitle: "Status Permintaan",
    inquiryRef: "Rujukan",
    statusVersionLabel: "Versi status",
    timelineTitle: "Kemas Kini Langsung",
    merchantNoteTitle: "Nota daripada Peniaga",
    directContactTitle: "Perlu berbual dengan kedai?",
    directContactHint:
      "Membuka WhatsApp atau menelefon menghubungkan anda terus dan tidak mengubah status permintaan.",
    whatsappCta: "WhatsApp Kedai",
    callCta: "Telefon Kedai",
    cancelPolicyNote:
      "Perlu ubah atau batalkan permintaan? Sila hubungi peniaga secara terus melalui WhatsApp atau telefon di atas.",
    copySecureLink: "Salin Pautan Jejak Peribadi",
    copiedSecureLink: "Pautan peribadi disalin!",
    missingTokenTitle: "Pautan akses peribadi diperlukan",
    missingTokenBody:
      "Demi privasi anda, permintaan tetamu hanya boleh dilihat menggunakan pautan peribadi dari peranti asal.",
    checkStatusCta: "Semak Status",
    itemsRequested: "Item dalam Permintaan Ini",
    simulateProgressDev: "Demo: Simulasi Kemas Kini Peniaga",
  },
  me: {
    title: "Saya & Pilihan",
    subtitle: "Tetapkan bandar, bahasa & sejarah sesi tetamu",
    townPrefTitle: "Bandar Pilihan",
    languageTitle: "Bahasa Aplikasi",
    guestSessionTitle: "Sejarah Sesi Tetamu",
    guestSessionDesc:
      "Hi!Town boleh digunakan tanpa pendaftaran wajib. Token akses permintaan anda kekal selamat di pelayar ini.",
    savedRequestsCount: (count) => `${count} permintaan disimpan di peranti ini`,
    clearHistoryCta: "Padam Sejarah Tetamu Tempatan",
    clearHistoryDone: "Sejarah tetamu tempatan telah dipadam.",
    privacyTitle: "Dasar Privasi & PDPA",
    privacyBody:
      "Di bawah PDPA Malaysia (Notis 2026-11-v1), maklumat hubungan anda hanya dikongsi dengan cawangan yang anda hantar permintaan. Hi!Town tidak menjual nombor telefon anda.",
    aboutTitle: "Tentang Hi!Town",
    aboutBody:
      "Hi!Town menghubungkan komuniti bandar Malaysia dengan peniaga kejiranan tersayang. Beli Lokal. Sokong Lokal.",
  },
  deliveryStates: {
    pending_delivery: {
      label: "Menghantar permintaan anda…",
      description: "Kami sedang menghantar pertanyaan anda kepada kedai sekarang.",
    },
    delivery_uncertain: {
      label: "Menyemak sama ada permintaan anda diterima…",
      description: "Gangguan sambungan sementara—kami sedang mengesahkan penerimaan secara automatik.",
    },
    delivered: {
      label: "Permintaan dihantar kepada peniaga",
      description: "Cawangan telah menerima pertanyaan anda dan akan membalas tidak lama lagi.",
    },
    delivery_failed: {
      label: "Tidak dapat menghubungi kedai secara automatik",
      description: "Anda boleh tekan WhatsApp atau Telefon di bawah untuk hubungi terus.",
    },
    requires_review: {
      label: "Dalam semakan ringkas",
      description: "Sistem sedang menyemak penghantaran permintaan ini. Anda juga boleh WhatsApp kedai.",
    },
  },
  merchantStatuses: {
    submitted: {
      label: "Dihantar",
      description: "Menunggu kedai menyemak permintaan anda.",
    },
    contacted: {
      label: "Kedai Menghubungi",
      description: "Peniaga telah menyemak dan menghubungi anda untuk pengesahan.",
    },
    confirmed: {
      label: "Disahkan",
      description: "Item dan masa telah disahkan terus bersama peniaga.",
    },
    completed: {
      label: "Selesai",
      description: "Telah diambil atau dihantar—terima kasih kerana menyokong peniaga lokal!",
    },
    cancelled: {
      label: "Dibatalkan",
      description: "Permintaan ini telah dibatalkan oleh kedai atau atas persetujuan bersama.",
    },
    expired: {
      label: "Tamat Tempoh",
      description: "Permintaan ini tamat tempoh sebelum disahkan.",
    },
  },
  errors: {
    INVALID_REQUEST: "Please check your request details and try again.",
    INVALID_AUTHENTICATION: "Service authentication failed. Please try again shortly.",
    INVALID_SIGNATURE: "Request verification failed. Please try again shortly.",
    REQUEST_EXPIRED: "Your request took too long to reach the shop. Please try sending again.",
    MERCHANT_NOT_FOUND: "This merchant is currently unavailable on Hi!Town.",
    OUTLET_NOT_FOUND: "This outlet is currently unavailable on Hi!Town.",
    EVENT_CONFLICT: "A status update conflict occurred. Please refresh for the latest status.",
    INTEGRATION_DISABLED: "Live requests are temporarily paused. Please check back shortly.",
    PRICE_CHANGED:
      "Harga bagi satu atau lebih item baru sahaja dikemas kini oleh peniaga. Sila semak harga terkini dan hantar semula.",
    ITEM_UNAVAILABLE:
      "Maaf, item dalam senarai anda baru sahaja habis di cawangan ini. Buang item tersebut atau pilih yang lain.",
    MERCHANT_NOT_ACCEPTING:
      "Kedai ini sedang menjeda permintaan masuk buat sementara waktu. Cuba sebentar lagi atau hubungi terus.",
    CATALOG_CHANGED:
      "Menu kedai ini baru sahaja dikemas kini. Sila semak item anda dan hantar semula.",
    IDEMPOTENCY_CONFLICT:
      "Rujukan permintaan ini telah digunakan dengan butiran berbeza. Sila muat semula dan cuba lagi.",
    INVALID_PHONE:
      "Sila masukkan nombor telefon Malaysia yang sah (cth. +60123456789).",
    INVALID_PRODUCT_OPTION:
      "Sebahagian pilihan item tidak lagi tersedia. Sila buka semula item dan laraskan pilihan anda.",
    UNSUPPORTED_FULFILLMENT:
      "Cawangan ini tidak menyokong pilihan ambil sendiri atau penghantaran tersebut.",
    INVALID_PICKUP_TIME:
      "Masa ambil pilihan tidak sah untuk waktu operasi kedai ini. Sila pilih masa lain.",
    INQUIRY_STALE:
      "Permintaan ini melebihi had 5 minit. Sila semak item anda dan hantar permintaan baharu.",
    PAYLOAD_TOO_LARGE:
      "Permintaan anda terlalu besar untuk dihantar. Sila ringkaskan nota atau kurangkan item.",
    UNSUPPORTED_MEDIA_TYPE:
      "Format permintaan tidak disokong. Sila muat semula halaman dan cuba lagi.",
    OUTLET_CLOSED:
      "Cawangan ini ditutup sekarang dan tidak menerima pra-pesanan. Semak waktu operasi di atas.",
    INVALID_OPTIONS:
      "Sebahagian pilihan tambahan tidak lagi tersedia. Sila buka semula item dan laraskan pilihan anda.",
    RATE_LIMIT_EXCEEDED:
      "Anda telah menghantar beberapa permintaan dalam masa singkat. Sila tunggu seminit sebelum cuba lagi.",
    TEMPORARILY_UNAVAILABLE:
      "Perkhidmatan sibuk buat sementara waktu. Sila cuba lagi sebentar lagi.",
    REPLAY_DETECTED:
      "Token keselamatan pendua dikesan. Sila muat semula dan hantar semula.",
    DELIVERY_TIMEOUT:
      "Sambungan ke kedai mengambil masa sedikit lama. Kami sedang menyemak status penerimaan.",
    UNAUTHORIZED_TOKEN:
      "Pautan jejak peribadi ini tidak sah atau telah tamat. Sila buka dari peranti asal.",
    INQUIRY_NOT_FOUND: "Kami tidak menemui permintaan ini. Sila semak semula pautan peribadi anda.",
    VALIDATION_ERROR: "Sila semak maklumat hubungan dan item pilihan anda, kemudian cuba lagi.",
    INTERNAL_ERROR: "Ralat teknikal berlaku di pihak kami. Sila cuba sebentar lagi.",
  },
};

const zh: Dictionary = {
  tagline: "好东西，就在身边。",
  nav: {
    home: "首页",
    explore: "发现",
    deals: "精选",
    requests: "咨询单",
    me: "我的",
  },
  common: {
    comingSoon: "即将上线",
    liveNow: "已开放",
    open: "营业中",
    preOrder: "可预留",
    closed: "休息中",
    notAccepting: "暂停接单",
    selfPickup: "到店自取",
    merchantDelivery: "店家配送",
    viewAll: "查看全部",
    add: "加入",
    added: "已加入",
    customize: "规格",
    optional: "可选",
    required: "必选",
    soldOut: "暂缺",
    back: "返回",
    refresh: "刷新",
    selectTown: "选择您的小镇",
    selectTownSubtitle: "Hi!Town 从峇株巴辖出发，逐步覆盖柔佛更多温暖小镇。",
    items: "件商品",
    item: "件商品",
    estimatedSubtotal: "预估小计",
    merchantQuotedFee: "由店家报价",
    clear: "清空",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "想喝咖啡、烤多士，还是新鲜出炉的面包？",
    categoriesTitle: "按分类逛逛",
    explorerBadgeTitle: "小镇探索家",
    explorerProgressLabel: (visited, goal) => `已探索 ${visited} / ${goal} 家本地好店`,
    explorerSubtitle: "逛逛峇株巴辖邻里好店，点亮您的专属小镇徽章。",
    explorerCompleted: "小镇达人！您已打卡 5 家峇株巴辖宝藏小店。",
    editorialSectionTitle: "邻里生活志",
    popularTitle: "今日附近人气好物",
    popularSubtitle: "点击 + 快速加入咨询清单，支持自取或店家配送",
    shopsTitle: "镇上好店",
    shopsSubtitle: "值得信赖的社区老店、烘焙坊与手艺工作室",
    comingSoonTownTitle: "小镇好店正在筹备中！",
    comingSoonTownBody: "我们正在邀请当地优质商家加入 Hi!Town，欢迎先逛逛峇株巴辖精选好店。",
    switchToBatuPahat: "立即逛逛峇株巴辖",
    liveEmptyTownTitle: "峇株巴辖本地商家正在陆续上线！",
    liveEmptyTownBody: "Hi!Town 已连接实时系统，目前尚未有商家发布实时菜单，敬请稍后再来逛逛。",
    liveEmptyRefreshCta: "刷新实时好店",
  },
  explore: {
    title: "发现小镇",
    subtitle: "按商品或店铺筛选本地美食、鲜果与生活好物",
    productsTab: "看商品",
    shopsTab: "逛好店",
    allCategories: "全部",
    allFulfillment: "不限方式",
    searchPlaceholder: "搜索咖啡、马来卤面、烘焙...",
    noResultsTitle: "暂时没有匹配的结果",
    noResultsBody: "试试清除筛选条件，或换个关键词搜索。",
    resetFilters: "重置筛选",
  },
  deals: {
    title: "小镇精选与优惠",
    subtitle: "峇株巴辖本地人推荐的晨间组合与社区好物",
    townPicksBadge: "小镇推荐",
    featuredPicksTitle: "今日邻里精选",
    neighborhoodHighlights: "本地街坊力荐",
    addToRequest: "加入咨询单",
  },
  outlet: {
    operatingHours: "营业时间",
    prepTime: "预计备货",
    fulfillmentModes: "履约方式",
    deliveryPolicyLabel: "配送说明",
    reviewRequest: "查看咨询单",
    addToRequest: "加入咨询单",
    itemNoteLabel: "给店家的备注（选填）",
    itemNotePlaceholder: "例如：少糖、面包代切、多加叁巴...",
    chooseUpTo: (max) => `最多选 ${max} 项`,
    chooseExact: (min) => `请选择 ${min} 项`,
    switchOutletTitle: "切换到另一家门店？",
    switchOutletBody: (currentOutlet, nextOutlet) =>
      `每张 Hi!Town 咨询单仅发送给单一门店。是否清空「${currentOutlet}」的已选商品，改为向「${nextOutlet}」发起咨询？`,
    switchOutletConfirm: "切换门店",
    switchOutletCancel: "保留当前",
    preOrderBanner: "门店目前处于休息时段，但仍接受下一个营业时段的预留咨询。",
    closedBanner: "该门店暂时停止接收新咨询，请稍后再试。",
  },
  requestNew: {
    title: "核对您的咨询单",
    emptyTitle: "您的咨询清单还是空的",
    emptyBody: "去逛逛峇株巴辖的本地茶室、烘焙坊或水果摊吧。",
    browseTown: "探索峇株巴辖",
    yourItems: "已选商品",
    subtotalDisclaimer: "预估小计 — 最终价格、付款方式与配送安排将由您与店家直接确认。",
    fulfillmentTitle: "您希望如何领取？",
    pickupOptionTitle: "到店自取",
    pickupOptionDesc: "按约定时间直接到门店柜台领取",
    pickupTimeLabel: "预计自取时间（选填）",
    pickupTimePlaceholder: "例如：今天上午 10:30",
    deliveryOptionTitle: "店家配送",
    deliveryOptionDesc: "由门店安排配送，具体配送费由店家直接报价",
    deliveryFeeLabel: "配送费",
    deliveryFeeQuoteValue: "由店家直接报价",
    deliveryAreaLabel: "送达区域与备注",
    deliveryAreaPlaceholder: "例如：Taman Bukit Pasir 保安亭附近，到达前请 WhatsApp",
    contactTitle: "您的联系方式",
    nameLabel: "您的称呼",
    namePlaceholder: "例如：美玲 / 陈先生",
    phoneLabel: "WhatsApp / 手机号码",
    phonePlaceholder: "+60123456789",
    phoneHint: "请填写马来西亚手机号（+60 或 01x 开头），方便店家联系您。",
    noteLabel: "给店家的整单备注（选填）",
    notePlaceholder: "还有什么需要告诉店家的吗？",
    pdpaTitle: "隐私与个人资料保护声明（PDPA）",
    pdpaConsentText: (outletName) =>
      `我同意仅为了处理本次咨询，将我的姓名、电话与清单内容分享给「${outletName}」。`,
    pdpaVersionTag: `隐私声明版本 ${PRIVACY_NOTICE_VERSION}`,
    marketingOptInText: "可选：接收 Hi!Town 峇株巴辖新店与当季精选资讯。",
    submitCta: "发送咨询单给店家",
    submittingCta: "正在发送您的咨询单…",
    noOnlinePaymentNote: "无需在此线上付款 — 与店家确认后直接向店家付款即可。",
    validationName: "请填写您的称呼，方便店家联系您。",
    validationPhone: "请输入有效的马来西亚手机号码（例如 +60123456789 或 0123456789）。",
    validationPdpa: "请勾选隐私保护声明后，再发送咨询单给店家。",
    validationDeliveryArea: "请填写您的配送区域或地址备注。",
  },
  requests: {
    title: "我的咨询单",
    subtitle: "在此设备实时查看店家回复与进度",
    emptyTitle: "还没有发送过咨询单",
    emptyBody: "向峇株巴辖的咖啡店、手作烘焙坊或鲜果摊发送您的第一张咨询单吧。",
    discoverButton: "去逛本地好店",
    localHistoryNote: "访客咨询单的私密查看凭证仅安全保存在您的本机设备上。",
    detailTitle: "咨询单进度",
    inquiryRef: "咨询编号",
    statusVersionLabel: "状态版本",
    timelineTitle: "状态时间轴",
    merchantNoteTitle: "店家留言",
    directContactTitle: "需要直接联系店家？",
    directContactHint: "点击 WhatsApp 或拨打电话将直接联系店家，不会自动更改咨询单状态。",
    whatsappCta: "WhatsApp 联系店家",
    callCta: "致电店家",
    cancelPolicyNote: "如需修改或取消本次咨询，请直接通过上方 WhatsApp 或电话与店家沟通。",
    copySecureLink: "复制私密追踪链接",
    copiedSecureLink: "已复制私密链接！",
    missingTokenTitle: "需要私密访问凭证",
    missingTokenBody: "为保护您的隐私，访客咨询单仅支持通过提交设备保存的私密链接查看。",
    checkStatusCta: "刷新最新状态",
    itemsRequested: "本次咨询商品",
    simulateProgressDev: "演示：模拟店家推进状态",
  },
  me: {
    title: "我的与偏好设置",
    subtitle: "管理您的小镇、语言与本机访客记录",
    townPrefTitle: "首选小镇",
    languageTitle: "界面语言",
    guestSessionTitle: "本机访客记录",
    guestSessionDesc: "无需强制注册即可使用 Hi!Town，您的咨询单私密访问凭证安全保存在本机浏览器中。",
    savedRequestsCount: (count) => `本机已保存 ${count} 张咨询单`,
    clearHistoryCta: "清除本机访客记录",
    clearHistoryDone: "已清除本机访客记录。",
    privacyTitle: "隐私政策与 PDPA 说明",
    privacyBody:
      "依据马来西亚 PDPA（声明版本 2026-11-v1），您的联系方式仅分享给您主动提交咨询的指定门店。Hi!Town 不出售您的号码，也不处理线上银行卡收款。",
    aboutTitle: "关于 Hi!Town",
    aboutBody: "Hi!Town 连接马来西亚小镇社区与深受喜爱的邻里商家。好东西，就在身边。",
  },
  deliveryStates: {
    pending_delivery: {
      label: "正在发送您的咨询单…",
      description: "我们正在将您的咨询内容送达门店。",
    },
    delivery_uncertain: {
      label: "正在确认店家是否已收到…",
      description: "网络稍有波动，系统正在自动核实店家是否已签收。",
    },
    delivered: {
      label: "已送达店家",
      description: "门店已收到您的咨询单，稍后会与您联系确认。",
    },
    delivery_failed: {
      label: "暂未能自动送达店家",
      description: "您可以直接点击下方 WhatsApp 或电话联系门店。",
    },
    requires_review: {
      label: "正在核对送达状态",
      description: "系统正在检查该咨询单的送达情况，您也可以直接 WhatsApp 联系店家。",
    },
  },
  merchantStatuses: {
    submitted: {
      label: "已提交",
      description: "等待店家查看您的咨询内容。",
    },
    contacted: {
      label: "店家已联系",
      description: "店家已查看并与您沟通确认细节。",
    },
    confirmed: {
      label: "已确认",
      description: "商品内容与领取/配送安排已与店家确认。",
    },
    completed: {
      label: "已完成",
      description: "已自取或送达，感谢支持本地好店！",
    },
    cancelled: {
      label: "已取消",
      description: "该咨询单已由店家或双方沟通后取消。",
    },
    expired: {
      label: "已过期",
      description: "该咨询单在确认前已超过有效时间。",
    },
  },
  errors: {
    INVALID_REQUEST: "Please check your request details and try again.",
    INVALID_AUTHENTICATION: "Service authentication failed. Please try again shortly.",
    INVALID_SIGNATURE: "Request verification failed. Please try again shortly.",
    REQUEST_EXPIRED: "Your request took too long to reach the shop. Please try sending again.",
    MERCHANT_NOT_FOUND: "This merchant is currently unavailable on Hi!Town.",
    OUTLET_NOT_FOUND: "This outlet is currently unavailable on Hi!Town.",
    EVENT_CONFLICT: "A status update conflict occurred. Please refresh for the latest status.",
    INTEGRATION_DISABLED: "Live requests are temporarily paused. Please check back shortly.",
    PRICE_CHANGED: "店家刚刚更新了部分商品价格，请核对最新价格后重新发送。",
    ITEM_UNAVAILABLE: "抱歉，清单中有商品刚刚售罄，请移除该商品或换选其他好物。",
    MERCHANT_NOT_ACCEPTING: "该门店目前暂时停止接收新咨询，请稍后再试或直接致电门店。",
    CATALOG_CHANGED: "该门店刚刚更新了菜单，请核对商品后重新发送。",
    IDEMPOTENCY_CONFLICT: "此咨询编号已被用于不同的内容，请刷新页面后重新提交。",
    INVALID_PHONE: "请输入有效的马来西亚手机号码（例如 +60123456789）。",
    INVALID_PRODUCT_OPTION: "部分所选规格目前不可用，请重新打开商品调整选项。",
    UNSUPPORTED_FULFILLMENT: "该门店目前不支持所选的自取或配送方式。",
    INVALID_PICKUP_TIME: "所选预计自取时间不符合门店营业时段，请更换时间。",
    INQUIRY_STALE: "此咨询单已超过 5 分钟有效期，请核对清单后重新提交。",
    PAYLOAD_TOO_LARGE: "咨询内容超出大小限制，请精简备注或减少商品数量。",
    UNSUPPORTED_MEDIA_TYPE: "请求格式不受支持，请刷新页面后重试。",
    OUTLET_CLOSED: "该门店目前未营业且未开启预留，请查看营业时间。",
    INVALID_OPTIONS: "部分所选规格目前不可用，请重新打开商品调整选项。",
    RATE_LIMIT_EXCEEDED: "您短时间内发送的咨询较多，请稍候一分钟后再试。",
    TEMPORARILY_UNAVAILABLE: "服务暂时繁忙，请稍候片刻再试。",
    REPLAY_DETECTED: "检测到重复的安全请求凭证，请刷新后重试。",
    DELIVERY_TIMEOUT: "与门店系统连接耗时较长，我们正在自动核实是否已送达。",
    UNAUTHORIZED_TOKEN: "私密访问凭证无效或已失效，请从原设备打开链接。",
    INQUIRY_NOT_FOUND: "找不到此咨询单，请检查您的私密追踪链接。",
    VALIDATION_ERROR: "请检查您的联系方式与已选商品后重试。",
    INTERNAL_ERROR: "系统开小差了，请稍后再试。",
  },
};

export const DICTIONARIES: Record<Locale, Dictionary> = { en, bm, zh };
