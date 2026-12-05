import type { ExploreFacilityFilterChipId } from "@/lib/location";
import type { DiscoveryMilestoneId } from "@/lib/personalization";
import type {
  DeliveryState,
  EventCategory,
  EventRankingTier,
  EventTimeframeFilter,
  Locale,
  LocalizedText,
  MerchantInquiryStatus,
  NiagaErrorCode,
  OutletAccessibilityKey,
  OutletNearbyFacilityType,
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
    imageUnavailable: string;
    loadingPhoto: string;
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
    noDealsYetTitle: (townName: string) => string;
    noDealsYetBody: (townName: string, shopCount: number) => string;
    browseLiveMenuCta: string;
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
  merchant: {
    ctaLabel: string;
    meCardBadge: string;
    meCardTitle: string;
    meCardDesc: string;
    meCardCta: string;
    homeBannerBadge: string;
    homeBannerTitle: string;
    homeBannerDesc: string;
    homeBannerCta: string;
    emptyTownPrompt: (townName: string) => string;
    emptyTownComingSoonPrompt: (townName: string) => string;
    emptyTownCta: string;
    pageBadge: string;
    heroTitle: string;
    heroSubtitle: string;
    heroPrimaryCta: string;
    heroSecondaryCta: string;
    townSectionTitle: string;
    townLiveNotice: (townName: string) => string;
    townComingSoonNotice: (townName: string) => string;
    townPickerHint: string;
    benefitsTitle: string;
    benefitsSubtitle: string;
    benefits: Array<{
      id: string;
      title: string;
      description: string;
    }>;
    termsNoteTitle: string;
    termsNoteBody: string;
    pathsTitle: string;
    pathsSubtitle: string;
    newMerchantBadge: string;
    newMerchantTitle: string;
    newMerchantDesc: string;
    newMerchantCta: string;
    newMerchantExternalHint: (townName: string) => string;
    newMerchantConfirmNote: string;
    existingMerchantBadge: string;
    existingMerchantTitle: string;
    existingMerchantDesc: string;
    existingMerchantSteps: string[];
    existingMerchantSecurityNote: string;
    publicListingLabel: string;
    publicListingHint: string;
    howItWorksTitle: string;
    howItWorksSubtitle: string;
    howItWorksSteps: Array<{
      title: string;
      description: string;
    }>;
    faqTitle: string;
    faqSubtitle: string;
    faqs: Array<{
      question: string;
      answer: string;
    }>;
    bottomCtaTitle: string;
    bottomCtaSubtitle: string;
    bottomBackHome: string;
  };
  states: {
    initialLoading: string;
    backgroundRefreshing: string;
    networkErrorTitle: string;
    networkErrorBody: string;
    catalogUnavailableTitle: string;
    catalogUnavailableBody: string;
    retryCta: string;
    loadingOptions: string;
    loadingInquiry: string;
  };
  pwa: {
    meAppExperienceTitle: string;
    installTitle: string;
    installCta: string;
    installShortCta: string;
    installBannerTitle: string;
    installBannerBody: string;
    installedBadge: string;
    installedDesc: string;
    meInstallDesc: string;
    meInstallBrowserHint: string;
    dismissCta: string;
    laterCta: string;
    iosSheetTitle: string;
    iosSheetSubtitle: string;
    iosStep1Title: string;
    iosStep1Safari: string;
    iosStep1Chrome: string;
    iosStep1Other: string;
    iosStep2Title: string;
    iosStep2Body: string;
    iosStep3Title: string;
    iosStep3Body: string;
    iosGotItCta: string;
    statusOnline: string;
    statusOffline: string;
    versionTitle: string;
    checkUpdateCta: string;
    updateNowCta: string;
    updateReadyTitle: string;
    updateReadyBody: string;
    updateDeferredNote: string;
    upToDateNote: string;
    updateCheckUnavailable: string;
    notificationsTitle: string;
    notificationsComingSoonDesc: string;
    offlineBannerText: string;
    backOnlineText: string;
    offlinePageTitle: string;
    offlinePageBody: string;
    offlineFreshnessNote: string;
    offlineRetryCta: string;
    offlineGoMeCta: string;
  };
  nationwide: {
    activeBadge: string;
    comingSoonBadge: string;
    suspendedBadge: string;
    selectorSubtitle: string;
    searchPlaceholder: string;
    recentTownsTitle: string;
    statesTitle: string;
    federalTerritoriesTag: string;
    useMyLocationCta: string;
    locatingCta: string;
    locationUnsupported: string;
    locationDenied: string;
    locationNotInMalaysia: string;
    locationSuggestedLabel: (townName: string, stateName: string, distanceKm: number) => string;
    useSuggestedCta: string;
    noTownMatchesTitle: string;
    noTownMatchesBody: string;
    postcodeMatchedLabel: (postcode: string) => string;
    comingSoonTitle: (townName: string) => string;
    comingSoonBody: (townName: string, stateName: string) => string;
    suspendedTitle: (townName: string) => string;
    suspendedBody: (townName: string, stateName: string) => string;
    switchTownCta: string;
    becomeMerchantInTownCta: string;
    switchTownCartTitle: string;
    switchTownCartBody: (currentTown: string, nextTown: string, itemCount: number) => string;
    switchTownCartConfirm: string;
    switchTownCartCancel: string;
    switchTownInquiriesSafeNote: string;
    allCategoriesLabel: string;
    businessCategoryLabel: string;
    changeTownCta: string;
    selectedTownLabel: string;
    townSuspendedNotice: (townName: string) => string;
    freePlanBadge: string;
    freePlanTitle: string;
    freePlanRm0Label: string;
    freePlanOutletsLabel: (count: number) => string;
    freePlanProductMgmt: string;
    freePlanCashier: string;
    freePlanDirectOrdering: string;
    freePlanCommissionLabel: string;
    postalParentBadge: string;
    postalParentTitle: (localityName: string) => string;
    postalParentBody: (localityName: string, parentName: string) => string;
    postalParentSelectParentCta: (parentName: string) => string;
    postalParentMerchantNotice: (localityName: string, parentName: string) => string;
    aliasMatchedLabel: (alias: string) => string;
    districtMatchedLabel: (district: string) => string;
  };
  personalization: {
    save: string;
    saved: string;
    removeSaved: string;
    savedToFavourites: string;
    removedFromFavourites: string;
    saveMerchantAria: (name: string) => string;
    unsaveMerchantAria: (name: string) => string;
    saveProductAria: (name: string) => string;
    unsaveProductAria: (name: string) => string;
    yourFavouritesTitle: string;
    yourFavouritesSubtitle: string;
    continueExploringTitle: string;
    continueExploringSubtitle: string;
    recentlyViewedTitle: string;
    recentlyViewedSubtitle: string;
    recommendedTitle: string;
    recommendedSubtitle: string;
    discoverNewTitle: string;
    discoverNewSubtitle: string;
    myHiTownTitle: string;
    myHiTownSubtitle: string;
    savedMerchantsTitle: string;
    savedProductsTitle: string;
    recentlyViewedHubTitle: string;
    myRequestsHubTitle: string;
    myRequestsHubSubtitle: string;
    openRequestsCta: string;
    privacySettingsTitle: string;
    localOnlyPrivacyNote: string;
    clearBrowsingHistoryCta: string;
    clearBrowsingHistoryDone: string;
    clearPersonalizationCta: string;
    clearPersonalizationDone: string;
    inquiriesPreservedNote: string;
    noSavedMerchants: string;
    noSavedProducts: string;
    noRecentlyViewed: string;
    unavailableBadge: string;
    removedListingNote: string;
    soldOutNote: string;
    otherTownBadge: (townName: string) => string;
    switchToViewCta: string;
    removeCta: string;
    catalogUnavailableNote: string;
    localExplorerTitle: string;
    townPassportTitle: string;
    townPassportEmpty: string;
    townPassportStats: (outlets: number, items: number) => string;
    outletsVisitedLabel: string;
    itemsExploredLabel: string;
    savedCountLabel: string;
    milestonesTitle: string;
    viewMilestonesCta: (unlocked: number, total: number) => string;
    hideMilestonesCta: string;
    clearPersonalizationConfirmTitle: string;
    clearPersonalizationConfirmBody: string;
    clearPersonalizationConfirmCta: string;
    clearPersonalizationCancelCta: string;
    milestoneUnlockedToast: (title: string) => string;
    milestones: Record<DiscoveryMilestoneId, { title: string; description: string }>;
  };
  account: {
    cardTitle: string;
    guestBadge: string;
    signedInBadge: string;
    guestSubtitle: string;
    signedInSubtitle: (email: string) => string;
    syncSaved: string;
    syncSaving: string;
    syncOffline: (pending: number) => string;
    syncRetryRequired: string;
    syncRetryCta: string;
    guestLocalPill: string;
    openAuthCta: string;
    closeAuthCta: string;
    tabSignIn: string;
    tabSignUp: string;
    tabMagicLink: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    displayNameLabel: string;
    displayNamePlaceholder: string;
    signInCta: string;
    signUpCta: string;
    magicLinkCta: string;
    forgotPasswordCta: string;
    resetPasswordSent: string;
    magicLinkSent: string;
    signUpConfirmSent: string;
    signedInToast: string;
    signedOutToast: string;
    profileSavedToast: string;
    authConfirmedNotice: string;
    recoveryPromptTitle: string;
    newPasswordLabel: string;
    updatePasswordCta: string;
    passwordUpdatedToast: string;
    profileSectionTitle: string;
    saveProfileCta: string;
    savingProfileCta: string;
    editProfileCta: string;
    cancelEditCta: string;
    profileSaveFailedError: string;
    profileSaveOfflineError: string;
    displayNameEmptyError: string;
    magicLinkSendingCta: string;
    magicLinkHintInvalidEmail: string;
    magicLinkHintCaptchaPending: string;
    magicLinkHintCaptchaExpired: string;
    magicLinkHintCaptchaError: string;
    signOutCta: string;
    switchAccountHint: string;
    notifPrefsTitle: string;
    notifPrefsSubtitle: string;
    notifInquiryUpdates: string;
    notifLocalDeals: string;
    notifTownLaunches: string;
    notifPushInactiveNote: string;
    deleteAccountCta: string;
    deleteAccountConfirmTitle: string;
    deleteAccountConfirmBody: string;
    deleteAccountConfirmCta: string;
    deleteAccountDoneToast: string;
    levelLabel: (level: number) => string;
    xpLabel: (xp: number) => string;
    levelNames: Record<number, string>;
    guestPreviewBadge: string;
    guestPreviewTitle: string;
    guestPreviewBody: string;
    guestPreviewCta: string;
    guestPreviewMilestonesHint: string;
    errorInvalidEmail: string;
    errorShortPassword: string;
    errorCaptchaRequired: string;
    errorCaptchaExpired: string;
    errorCaptchaFailed: string;
    retryCaptchaCta: string;
    errorGeneric: string;
    lastSyncedLabel: (time: string) => string;
  };
  gamification: {
    missionsTitle: string;
    missionsSubtitle: string;
    missionsCompletedCount: (done: number, total: number) => string;
    missionCompletedBadge: string;
    missionInProgressBadge: string;
    missionActionCta: string;
    missionCompletedToast: (title: string, xp: number) => string;
    xpGainLabel: (xp: number) => string;
    nextLevelLabel: (level: number, title: string) => string;
    xpToNextLabel: (xp: number) => string;
    maxLevelBadge: string;
    earnedAchievementsTitle: string;
    upcomingAchievementsTitle: string;
    noEarnedAchievementsYet: string;
    allAchievementsUnlocked: string;
    viewAllMissionsCta: string;
    noEligibleMissionsNote: string;
    nonFinancialFootnote: string;
  };
  aiDiscovery: {
    badge: string;
    title: string;
    subtitle: (townName: string) => string;
    exploreToggleOpen: string;
    exploreToggleClose: string;
    inputPlaceholder: string;
    sendCta: string;
    cancelCta: string;
    loadingText: string;
    newChatCta: string;
    budgetLabel: string;
    budgetAny: string;
    budgetUnderRm: (rm: number) => string;
    suggestedTitle: string;
    suggestedPrompts: readonly string[];
    merchantsHeading: string;
    productsHeading: string;
    viewShopCta: string;
    viewItemCta: string;
    estimatedBudgetBadge: string;
    estimatedTotalLabel: (totalFormatted: string, budgetRm: number) => string;
    followUpTitle: string;
    groundedFootnote: string;
    errorUnavailableTitle: string;
    errorUnavailableBody: string;
    retryCta: string;
    browseExploreCta: string;
    cancelledNotice: string;
    signInRequiredTitle: string;
    signInRequiredBody: string;
    signInCta: string;
    disabledTitle: string;
    disabledBody: string;
    quotaReachedTitle: string;
    concurrencyBusyTitle: string;
    voice: {
      speakCta: string;
      stopListeningCta: string;
      cancelListeningCta: string;
      listeningLabel: (langLabel: string) => string;
      listeningHint: string;
      reviewBeforeSendHint: string;
      spokenLanguageLabel: string;
      languageNames: Record<Locale, string>;
      disclosureTitle: string;
      disclosureBody: string;
      disclosureContinueCta: string;
      disclosureTypeInsteadCta: string;
      privacyFootnote: string;
      unsupportedNotice: string;
      errorPermissionDenied: string;
      errorNoMicrophone: string;
      errorNoSpeech: string;
      errorTimeout: string;
      errorNetwork: string;
      errorLanguageNotSupported: string;
      errorInterrupted: string;
      errorGeneric: string;
      cancelledNotice: string;
      listenCta: string;
      stopSpeakingCta: string;
      replayCta: string;
      speakingStatus: string;
      playbackUnavailableNotice: string;
      playbackNoMatchingVoiceNotice: (langLabel: string) => string;
      playbackErrorNotice: string;
    };
  };
  events: {
    happeningInTownTitle: string;
    happeningInTownSubtitle: (townName: string) => string;
    seeAllEvents: string;
    directoryTitle: string;
    directorySubtitle: (townName: string) => string;
    policyExplanation: string;
    communityPolicyLink: string;
    submissionTermsLink: string;
    organizerPromptTitle: string;
    organizerPromptBody: string;
    organizerSubmitCta: string;
    organizerRegisterCta: string;
    organizerGuideNote: string;
    organizerNewNote: string;
    searchPlaceholder: string;
    dateFromLabel: string;
    dateToLabel: string;
    clearFilters: string;
    loadMore: string;
    loadingMore: string;
    initialLoading: string;
    emptyTitle: (townName: string) => string;
    emptyBody: string;
    emptyFilteredTitle: string;
    emptyFilteredBody: string;
    errorTitle: string;
    errorBody: string;
    networkErrorTitle: string;
    networkErrorBody: string;
    cursorExpiredBody: string;
    retryCta: string;
    disabledTitle: string;
    disabledBody: string;
    backToHome: string;
    backToEvents: string;
    unavailableTitle: string;
    unavailableBody: string;
    devPreviewBadge: string;
    multiDayBadge: string;
    statusScheduled: string;
    statusOngoing: string;
    statusEnded: string;
    feeLabel: string;
    feeFree: string;
    feeNotSpecified: string;
    dateAndTimeLabel: string;
    venueLabel: string;
    organizerLabel: string;
    descriptionLabel: string;
    accessibilityLabel: string;
    nearbyFacilitiesLabel: string;
    contactOrganizerLabel: string;
    contactNotProvided: string;
    callOrganizer: string;
    whatsappOrganizer: string;
    getDirections: string;
    shareEvent: string;
    linkCopied: string;
    directArrangementNote: string;
    reportEventLink: string;
    allCategories: string;
    categories: Record<EventCategory, string>;
    timeframes: Record<EventTimeframeFilter, string>;
    rankingTiers: Record<EventRankingTier, string>;
  };
  location: {
    findNearby: string;
    nearbyActive: string;
    useMyLocation: string;
    refreshLocation: string;
    clearLocation: string;
    locating: string;
    tryAgain: string;
    browseManually: string;
    discoverMode: string;
    nearbyMode: string;
    nearbyModeTitle: (townName: string) => string;
    nearbyModePromptTitle: string;
    nearbyModePromptBody: (townName: string) => string;
    sessionPrivacyNote: string;
    approximateNote: string;
    distanceFilterLabel: string;
    withinKm: (km: number) => string;
    anyDistance: string;
    lowAccuracyNote: (accuracyMeters: number) => string;
    staleLocationNote: string;
    unknownLocationSectionTitle: string;
    unknownLocationSectionNote: string;
    unknownLocationBadge: string;
    noOutletsWithinRadius: (km: number, townName: string) => string;
    showAnyDistance: string;
    errorDenied: string;
    errorUnavailable: string;
    errorTimeout: string;
    errorUnsupported: string;
    errorOffline: string;
    areYouNearTown: (townName: string, distanceKm: number) => string;
    switchTownCta: (townName: string) => string;
    stayHereCta: string;
    suggestedTownComingSoonNote: (townName: string) => string;
    suggestedTownSuspendedNote: (townName: string) => string;
    locationSectionTitle: string;
    addressUnavailable: string;
    getDirections: string;
    directionsUnavailable: string;
    verificationUnverified: string;
    verificationMerchantDeclared: string;
    verificationIndependentlyVerified: string;
    addressVerifiedCoordsMissingNote: string;
    recordedOn: (date: string) => string;
    accessibilitySectionTitle: string;
    accessibilityDisclaimer: string;
    accessibilityYes: string;
    accessibilityNo: string;
    accessibilityUnknown: string;
    accessibilityNoneDisclosed: string;
    accessibilityUndisclosedToggle: (count: number) => string;
    accessibilityLabels: Record<OutletAccessibilityKey, string>;
    facilitiesSectionTitle: string;
    facilitiesNoneDisclosed: string;
    facilitiesDisclaimer: string;
    onsiteBadge: string;
    nearbyBadge: string;
    distanceFromOutlet: (compactDist: string) => string;
    facilityDirectionsCta: string;
    facilityDirectionsUnavailable: string;
    facilityTypes: Record<OutletNearbyFacilityType, string>;
    filtersToggleLabel: string;
    clearFacilityFilters: string;
    noFacilityMatchesTitle: string;
    noFacilityMatchesBody: string;
    filterChips: Record<ExploreFacilityFilterChipId, string>;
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
    selectTownSubtitle: "Browse towns across all 13 Malaysian states & 3 Federal Territories.",
    items: "items",
    item: "item",
    estimatedSubtotal: "Estimated Subtotal",
    merchantQuotedFee: "Quoted by merchant",
    clear: "Clear",
    imageUnavailable: "Photo not available",
    loadingPhoto: "Loading photo…",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "Craving kopi, toast, or fresh bakes?",
    categoriesTitle: "Explore your town",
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
    subtitle: "Handpicked local bundles and morning favorites around town",
    townPicksBadge: "Local Highlight",
    featuredPicksTitle: "Today's Neighborhood Picks",
    neighborhoodHighlights: "Why locals love these spots",
    addToRequest: "Add to Request",
    noDealsYetTitle: (townName) => `No special deals posted in ${townName} yet`,
    noDealsYetBody: (townName, shopCount) =>
      `${shopCount} live shop${shopCount === 1 ? "" : "s"} in ${townName} ${
        shopCount === 1 ? "is" : "are"
      } open to browse right now. Explore the full live menu!`,
    browseLiveMenuCta: "Browse Live Menu",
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
  merchant: {
    ctaLabel: "Become a Merchant",
    meCardBadge: "0% Hi!Town Commission",
    meCardTitle: "Own a local shop in town?",
    meCardDesc:
      "Connect your Niaga AI catalog to Hi!Town so nearby customers can discover your menu and send inquiries directly.",
    meCardCta: "Become a Merchant",
    homeBannerBadge: "For Local Shops",
    homeBannerTitle: "List your neighborhood shop on Hi!Town",
    homeBannerDesc:
      "0% Hi!Town marketplace transaction commission. Manage your menu in Niaga AI and arrange payment & pickup directly with locals.",
    homeBannerCta: "Become a Merchant",
    emptyTownPrompt: (townName) =>
      `Run a shop in ${townName}? Be among the first local merchants to publish on Hi!Town.`,
    emptyTownComingSoonPrompt: (townName) =>
      `Own a shop in ${townName}? Register early via Niaga AI as we prepare to open your town.`,
    emptyTownCta: "Become a Merchant",
    pageBadge: "Hi!Town for Local Merchants",
    heroTitle: "Your town. Your customers. Your business.",
    heroSubtitle:
      "Join Hi!Town and introduce your products to customers in your local community.",
    heroPrimaryCta: "Join Hi!Town",
    heroSecondaryCta: "Already using Niaga AI? Activate your listing.",
    townSectionTitle: "Choose your shop's town",
    townLiveNotice: (townName) =>
      `${townName} is our live launch town. Eligible shops with a published Hi!Town channel in Niaga AI can appear here directly.`,
    townComingSoonNotice: (townName) =>
      `${townName} is not live for public browsing yet. Local shops can still register via Niaga AI ahead of rollout—outlets appear once your town opens and eligibility rules are met.`,
    townPickerHint: "Your selected town will be included in the Niaga AI registration link below.",
    benefitsTitle: "Why local merchants join Hi!Town",
    benefitsSubtitle: "Simple local discovery without a second system to maintain",
    benefits: [
      {
        id: "zero-commission",
        title: "0% Hi!Town transaction commission",
        description:
          "Hi!Town charges 0% marketplace transaction commission on customer inquiries sent through the app.",
      },
      {
        id: "local-discovery",
        title: "Local product & shop discovery",
        description:
          "Help nearby town residents browse your dishes, baked goods, produce, or everyday items right from their phone.",
      },
      {
        id: "single-catalog",
        title: "Menu managed in Niaga AI",
        description:
          "Update items, prices, options, and availability once in Niaga AI—no duplicate product-management system needed.",
      },
      {
        id: "cashier-inquiries",
        title: "Inquiries handled in Niaga AI Cashier",
        description:
          "Incoming Hi!Town customer inquiries go straight to your Niaga AI Cashier workflow so your team can respond promptly.",
      },
      {
        id: "direct-arrangement",
        title: "Direct payment & pickup or delivery",
        description:
          "Confirm final details, collect payment, and arrange self-pickup or merchant delivery directly with your customer.",
      },
    ],
    termsNoteTitle: "Good to know",
    termsNoteBody:
      "Hi!Town charges 0% marketplace transaction commission. Standard Niaga AI subscription terms and outlet eligibility/publication rules apply. Hi!Town does not guarantee sales volume or offer free Niaga AI subscriptions.",
    pathsTitle: "Two ways to get started",
    pathsSubtitle: "Pick the path that matches your shop today",
    newMerchantBadge: "New to Niaga AI",
    newMerchantTitle: "Register my business",
    newMerchantDesc:
      "Don't have a Niaga AI merchant account yet? Create your business workspace on Niaga AI first, then set up your catalog and Hi!Town sales channel.",
    newMerchantCta: "Register my business",
    newMerchantExternalHint: (townName) => `Opens niagaai.my in a new tab (${townName})`,
    newMerchantConfirmNote:
      "Business registration, account setup, and town parameter handling are confirmed directly by Niaga AI.",
    existingMerchantBadge: "Existing Niaga AI Merchant",
    existingMerchantTitle: "Already using Niaga AI? Activate Hi!Town",
    existingMerchantDesc:
      "No new account needed. Enable Hi!Town directly inside your existing Niaga AI merchant workspace:",
    existingMerchantSteps: [
      "Sign in to your existing Niaga AI workspace.",
      "Open Admin → Selling Methods → Configure Hi!Town.",
      "Select your outlet and products.",
      "Approve public contact details.",
      "Publish the outlet.",
      "Enable inquiries when ready.",
    ],
    existingMerchantSecurityNote:
      "For your security, never enter your Niaga AI password inside Hi!Town. All merchant login, catalog edits, and publication settings stay inside Niaga AI.",
    publicListingLabel: "Public outlet listing URL format",
    publicListingHint:
      "Once your outlet is published in Niaga AI, customers can open and share your storefront directly at:",
    howItWorksTitle: "How it works",
    howItWorksSubtitle: "From setup to local customer inquiries in 3 steps",
    howItWorksSteps: [
      {
        title: "Register or connect in Niaga AI",
        description:
          "Sign up as a new business on Niaga AI or activate the Hi!Town channel in your existing Niaga AI workspace.",
      },
      {
        title: "Set up & publish your products",
        description:
          "Pick the outlet, menu items, hours, and public contact details you want to publish from your Niaga AI catalog.",
      },
      {
        title: "Receive local customer inquiries",
        description:
          "Customer inquiries arrive in Niaga AI Cashier. Confirmation, payment, and self-pickup or delivery are arranged directly between you and the customer.",
      },
    ],
    faqTitle: "Frequently asked questions",
    faqSubtitle: "Clear answers before you join",
    faqs: [
      {
        question: "Does Hi!Town charge a transaction commission?",
        answer:
          "No. Hi!Town charges 0% marketplace transaction commission on customer inquiries. Standard Niaga AI subscription terms and outlet eligibility rules still apply.",
      },
      {
        question: "Do I need a Niaga AI account to list on Hi!Town?",
        answer:
          "Yes. Niaga AI is the single source of truth for merchant accounts, outlets, catalogs, pricing, availability, and Cashier inquiry handling—so you never have to manage two separate product lists.",
      },
      {
        question: "I already use Niaga AI. How do I join Hi!Town?",
        answer:
          "Sign in to your existing Niaga AI merchant workspace, go to Admin → Selling Methods, configure the Hi!Town sales channel, select your outlet and products, approve your public contact details, and publish your outlet when eligible.",
      },
      {
        question: "How do I receive and reply to customer inquiries?",
        answer:
          "Inquiries submitted on Hi!Town are delivered into Niaga AI Cashier. From there, your team can review the request and follow up directly with the customer.",
      },
      {
        question: "How are payment and delivery handled?",
        answer:
          "Payment and self-pickup or merchant delivery are arranged directly between you and the customer. Hi!Town does not process online payments, hold merchant funds, or force third-party delivery couriers.",
      },
      {
        question: "Which towns are supported?",
        answer:
          "Hi!Town launches first in Batu Pahat, Johor. Local shops in nearby Johor towns such as Yong Peng, Kluang, and Muar can register early via Niaga AI, and outlets will appear publicly once their town launches and publication requirements are met.",
      },
    ],
    bottomCtaTitle: "Ready to welcome more neighbors?",
    bottomCtaSubtitle:
      "Start your business setup on Niaga AI or activate Hi!Town from Selling Methods in your existing workspace.",
    bottomBackHome: "Back to Hi!Town Home",
  },
  states: {
    initialLoading: "Loading local shops…",
    backgroundRefreshing: "Refreshing latest menu…",
    networkErrorTitle: "Couldn't reach Hi!Town right now",
    networkErrorBody:
      "Please check your internet connection and tap Try Again to reload local shops.",
    catalogUnavailableTitle: "Catalog temporarily unavailable",
    catalogUnavailableBody:
      "Live merchant sync is briefly unavailable right now. Please try again in a moment.",
    retryCta: "Try Again",
    loadingOptions: "Loading item options…",
    loadingInquiry: "Loading your request status…",
  },
  pwa: {
    meAppExperienceTitle: "App Experience",
    installTitle: "Install Hi!Town",
    installCta: "Install Hi!Town",
    installShortCta: "Install",
    installBannerTitle: "Add Hi!Town to your Home Screen",
    installBannerBody: "Open Batu Pahat shops faster in full-screen app mode.",
    installedBadge: "Installed",
    installedDesc: "You're using Hi!Town in installed app mode.",
    meInstallDesc:
      "Add Hi!Town to your home screen for one-tap access and a smoother mobile shopping feel.",
    meInstallBrowserHint:
      "To install, open your browser menu and select \"Install app\" or \"Add to Home Screen\".",
    dismissCta: "Not now",
    laterCta: "Later",
    iosSheetTitle: "Install Hi!Town on iOS",
    iosSheetSubtitle: "Follow these 3 quick steps to add Hi!Town to your Home Screen:",
    iosStep1Title: "Open the Share menu",
    iosStep1Safari: "Tap the Share icon (square with upward arrow) at the bottom or top bar in Safari.",
    iosStep1Chrome: "Tap the Share icon in the top-right address bar of Chrome.",
    iosStep1Other:
      "Tap your browser's Share menu (or open Hi!Town in Safari if \"Add to Home Screen\" isn't shown).",
    iosStep2Title: "Select \"Add to Home Screen\"",
    iosStep2Body: "Scroll down the share sheet and tap \"Add to Home Screen\".",
    iosStep3Title: "Confirm installation",
    iosStep3Body: "Tap \"Add\" in the top-right corner to place Hi!Town on your Home Screen.",
    iosGotItCta: "Got it",
    statusOnline: "Online",
    statusOffline: "Offline",
    versionTitle: "App Version & Updates",
    checkUpdateCta: "Check for updates",
    updateNowCta: "Update now",
    updateReadyTitle: "New Hi!Town version ready",
    updateReadyBody: "Reload safely to get the latest improvements.",
    updateDeferredNote: "Finish or save your current request before reloading to apply the update.",
    upToDateNote: "You're on the latest Hi!Town version.",
    updateCheckUnavailable: "Update check isn't available in this browser right now.",
    notificationsTitle: "Inquiry Notifications",
    notificationsComingSoonDesc:
      "Transactional updates for your Hi!Town inquiries are planned for a future update. For now, check live status anytime in Requests.",
    offlineBannerText: "You're offline — live shop menus will refresh when you reconnect.",
    backOnlineText: "Back online — refreshing the latest town listings…",
    offlinePageTitle: "You're currently offline",
    offlinePageBody:
      "Reconnect to browse live neighborhood menus and send inquiries to local shops.",
    offlineFreshnessNote:
      "To keep prices and stock accurate, Hi!Town does not display expired menus as current while offline.",
    offlineRetryCta: "Try Again",
    offlineGoMeCta: "Open Me & App Settings",
  },
  nationwide: {
    activeBadge: "Active",
    comingSoonBadge: "Coming soon",
    suspendedBadge: "Paused",
    selectorSubtitle: "Search by town, state, or 5-digit Malaysian postcode across all 13 states & 3 Federal Territories.",
    searchPlaceholder: "Search town, state, or postcode (e.g. 83000)...",
    recentTownsTitle: "Recently viewed",
    statesTitle: "Browse by State & Federal Territory",
    federalTerritoriesTag: "Federal Territory",
    useMyLocationCta: "Use my location",
    locatingCta: "Checking location…",
    locationUnsupported: "Location services are not available in this browser.",
    locationDenied: "Location access was declined. You can search by town name or postcode anytime.",
    locationNotInMalaysia: "We couldn't match a nearby Malaysian town from your current location.",
    locationSuggestedLabel: (townName, stateName, distanceKm) =>
      `Nearest match: ${townName}, ${stateName} (~${Math.max(1, Math.round(distanceKm))} km)`,
    useSuggestedCta: "Select town",
    noTownMatchesTitle: "No matching towns found",
    noTownMatchesBody: "Try searching another town name, state name, or verified 5-digit postcode.",
    postcodeMatchedLabel: (postcode) => `Postcode ${postcode}`,
    comingSoonTitle: (townName) => `${townName} is coming soon!`,
    comingSoonBody: (townName, stateName) =>
      `Hi!Town has not launched live shopping in ${townName}, ${stateName} yet. Local merchants can register early via Niaga AI, or you can switch to an active town to browse today.`,
    suspendedTitle: (townName) => `${townName} is temporarily paused`,
    suspendedBody: (townName, stateName) =>
      `Live shopping in ${townName}, ${stateName} is currently paused for maintenance or rollout updates. Please check back later or switch to another active town.`,
    switchTownCta: "Switch Town",
    becomeMerchantInTownCta: "Become a Merchant",
    switchTownCartTitle: "Switch towns & clear request list?",
    switchTownCartBody: (currentTown, nextTown, itemCount) =>
      `Your current request list has ${itemCount} item(s) from ${currentTown}. Switching to ${nextTown} will clear your cart so items stay matched to one town.`,
    switchTownCartConfirm: "Clear cart & switch town",
    switchTownCartCancel: "Keep current town",
    switchTownInquiriesSafeNote: "Your sent inquiries and tracking history stay safely saved.",
    allCategoriesLabel: "All Categories",
    businessCategoryLabel: "Category",
    changeTownCta: "Change Town",
    selectedTownLabel: "Selected town",
    townSuspendedNotice: (townName) =>
      `${townName} is currently paused for live shopping. Merchants can still register or prepare their catalog in Niaga AI.`,
    freePlanBadge: "Verified Niaga AI Starter Offer",
    freePlanTitle: "Start on Niaga AI Free Plan",
    freePlanRm0Label: "RM0/month starter plan",
    freePlanOutletsLabel: (count) => `${count} active ${count === 1 ? "outlet" : "outlets"} included`,
    freePlanProductMgmt: "Product management in Niaga AI",
    freePlanCashier: "Cashier for customer inquiries in Niaga AI",
    freePlanDirectOrdering: "Direct ordering with customers",
    freePlanCommissionLabel: "0% Hi!Town marketplace commission",
    postalParentBadge: "Postal locality",
    postalParentTitle: (localityName) => `${localityName} requires a town selection`,
    postalParentBody: (localityName, parentName) =>
      `${localityName} is a postal locality under ${parentName}, not a separate Hi!Town marketplace destination. Choose ${parentName} or pick another Malaysian town to continue.`,
    postalParentSelectParentCta: (parentName) => `Select ${parentName}`,
    postalParentMerchantNotice: (localityName, parentName) =>
      `${localityName} is a postal locality under ${parentName}. Select an official Hi!Town town (such as ${parentName}) before registering your outlet.`,
    aliasMatchedLabel: (alias) => `Also known as ${alias}`,
    districtMatchedLabel: (district) => `District: ${district}`,
  },
  personalization: {
    save: "Save",
    saved: "Saved",
    removeSaved: "Remove",
    savedToFavourites: "Saved to favourites",
    removedFromFavourites: "Removed from favourites",
    saveMerchantAria: (name) => `Save ${name} to favourites`,
    unsaveMerchantAria: (name) => `Remove ${name} from favourites`,
    saveProductAria: (name) => `Save ${name} to favourites`,
    unsaveProductAria: (name) => `Remove ${name} from favourites`,
    yourFavouritesTitle: "Your Favourites",
    yourFavouritesSubtitle: "Live local spots and picks you saved on this device",
    continueExploringTitle: "Continue Exploring",
    continueExploringSubtitle: "Fresh menu picks from shops you recently visited",
    recentlyViewedTitle: "Recently Viewed",
    recentlyViewedSubtitle: "Quickly jump back to items you just checked out",
    recommendedTitle: "Recommended for You",
    recommendedSubtitle: "Matched to what you have browsed and saved in town",
    discoverNewTitle: "Discover Something New",
    discoverNewSubtitle: "Available local finds you haven't explored yet",
    myHiTownTitle: "My Hi!Town",
    myHiTownSubtitle: "Your local discovery summary on this device",
    savedMerchantsTitle: "Saved Merchants",
    savedProductsTitle: "Saved Products",
    recentlyViewedHubTitle: "Recently Viewed",
    myRequestsHubTitle: "My Requests",
    myRequestsHubSubtitle: "Track merchant replies and open private inquiry links",
    openRequestsCta: "Open Requests",
    privacySettingsTitle: "Privacy Settings",
    localOnlyPrivacyNote:
      "Favourites, recently viewed history, Town Passport stamps, and preferences are stored only on this device (localStorage) — no account required.",
    clearBrowsingHistoryCta: "Clear browsing history",
    clearBrowsingHistoryDone: "Browsing history cleared.",
    clearPersonalizationCta: "Clear Personalization Data",
    clearPersonalizationDone: "Personalization data cleared. Your inquiry history is untouched.",
    inquiriesPreservedNote:
      "Clearing personalization resets saved items, history, and explorer stamps while keeping your saved inquiry tracking credentials safe.",
    noSavedMerchants: "Tap the heart on any shop to keep it handy here.",
    noSavedProducts: "Tap the heart on any item to save it for later.",
    noRecentlyViewed: "Shops and products you browse will appear here automatically.",
    unavailableBadge: "Unavailable",
    removedListingNote: "No longer listed in the current live catalog.",
    soldOutNote: "Currently unavailable at this outlet.",
    otherTownBadge: (townName) => `In ${townName}`,
    switchToViewCta: "Switch town",
    removeCta: "Remove",
    catalogUnavailableNote: "Live catalog is currently unavailable — saved items will refresh when available.",
    localExplorerTitle: "Local Explorer",
    townPassportTitle: "Town Passport",
    townPassportEmpty: "Visit a live shop or view local items to collect your first town stamp.",
    townPassportStats: (outlets, items) => `${outlets} shop(s) · ${items} item(s)`,
    outletsVisitedLabel: "Shops Visited",
    itemsExploredLabel: "Items Explored",
    savedCountLabel: "Saved",
    milestonesTitle: "Discovery Milestones",
    viewMilestonesCta: (unlocked, total) => `Milestones (${unlocked}/${total})`,
    hideMilestonesCta: "Hide",
    clearPersonalizationConfirmTitle: "Reset personalization on this device?",
    clearPersonalizationConfirmBody:
      "This clears saved shops, saved items, browsing history, and Town Passport stamps. Your guest inquiry tracking links stay safe.",
    clearPersonalizationConfirmCta: "Yes, clear data",
    clearPersonalizationCancelCta: "Cancel",
    milestoneUnlockedToast: (title) => `Milestone unlocked: ${title}`,
    milestones: {
      first_spot: {
        title: "First Local Spot",
        description: "Visited your first neighborhood shop on Hi!Town",
      },
      curious_taster: {
        title: "Curious Browser",
        description: "Explored 3 unique local items",
      },
      local_regular: {
        title: "Local Regular",
        description: "Visited 3 unique neighborhood shops",
      },
      neighborhood_pro: {
        title: "Neighborhood Pro",
        description: "Visited 5 unique neighborhood shops",
      },
      town_hopper: {
        title: "Town Hopper",
        description: "Collected Town Passport stamps in 2 or more towns",
      },
      favourite_curator: {
        title: "Favourite Curator",
        description: "Saved 3 or more local shops or items",
      },
    },
  },
  account: {
    cardTitle: "Account & Cloud Sync",
    guestBadge: "Guest",
    signedInBadge: "Signed In",
    guestSubtitle: "Browse freely, save local favourites, and send inquiries. Sign in to sync across devices and unlock Explorer XP & Town Passport.",
    signedInSubtitle: (email) => `Auto-synced as ${email}`,
    syncSaved: "Saved",
    syncSaving: "Saving…",
    syncOffline: (pending) => (pending > 0 ? `Offline · ${pending} pending` : "Offline"),
    syncRetryRequired: "Retry required",
    syncRetryCta: "Retry sync",
    guestLocalPill: "Local device",
    openAuthCta: "Sign in / Create account",
    closeAuthCta: "Close",
    tabSignIn: "Sign In",
    tabSignUp: "Create Account",
    tabMagicLink: "Magic Link",
    emailLabel: "Email address",
    emailPlaceholder: "you@example.com",
    passwordLabel: "Password",
    passwordPlaceholder: "At least 8 characters",
    displayNameLabel: "Display name",
    displayNamePlaceholder: "e.g. Mei Ling / Amir",
    signInCta: "Sign in with Email",
    signUpCta: "Create Free Account",
    magicLinkCta: "Send Magic Sign-In Link",
    forgotPasswordCta: "Forgot password?",
    resetPasswordSent: "Password reset email sent. Check your inbox to set a new password.",
    magicLinkSent: "Magic sign-in link sent! Check your email inbox on this device.",
    signUpConfirmSent: "Verification email sent! Confirm your email link to finish signing in.",
    signedInToast: "Signed in — syncing your Hi!Town account automatically",
    signedOutToast: "Signed out — you can keep browsing as a guest",
    profileSavedToast: "Profile & preferences saved",
    authConfirmedNotice: "Email link confirmed — your session is active.",
    recoveryPromptTitle: "Set a new password",
    newPasswordLabel: "New password",
    updatePasswordCta: "Update Password",
    passwordUpdatedToast: "Password updated successfully",
    profileSectionTitle: "Customer Profile",
    saveProfileCta: "Save profile",
    savingProfileCta: "Saving…",
    editProfileCta: "Edit profile",
    cancelEditCta: "Cancel",
    profileSaveFailedError: "Couldn't save your display name right now. Your draft is kept — please try again.",
    profileSaveOfflineError: "You're offline. Reconnect to save your display name to your account.",
    displayNameEmptyError: "Please enter a display name before saving.",
    magicLinkSendingCta: "Sending magic link…",
    magicLinkHintInvalidEmail: "Enter a valid email address to enable sending a magic sign-in link.",
    magicLinkHintCaptchaPending: "Complete the security verification above to enable sending.",
    magicLinkHintCaptchaExpired: "Security verification expired — tap Retry above to verify again.",
    magicLinkHintCaptchaError: "Security verification failed to load — tap Retry above to try again.",
    signOutCta: "Sign out",
    switchAccountHint: "To switch accounts, sign out first—your next sign-in loads cleanly without mixing saved items.",
    notifPrefsTitle: "Notification Preferences",
    notifPrefsSubtitle: "Choose which updates you want when notifications launch (automatically saved to your account; Web Push is not active yet).",
    notifInquiryUpdates: "Inquiry status updates",
    notifLocalDeals: "Local town deals & highlights",
    notifTownLaunches: "New Malaysian town launches",
    notifPushInactiveNote: "Stored preference only — browser push notifications are not enabled yet.",
    deleteAccountCta: "Delete Account & Cloud Data",
    deleteAccountConfirmTitle: "Delete your Hi!Town account permanently?",
    deleteAccountConfirmBody: "This permanently removes your account, saved items, cart, Town Passport, and profile from the cloud. Any existing merchant inquiry records remain unaffected.",
    deleteAccountConfirmCta: "Yes, delete account",
    deleteAccountDoneToast: "Account & cloud data deleted.",
    levelLabel: (level) => `Level ${level}`,
    xpLabel: (xp) => `${xp} XP`,
    levelNames: {
      1: "Neighborhood Newcomer",
      2: "Local Explorer",
      3: "Town Insider",
      4: "Community Guide",
      5: "Malaysia Trailblazer",
      6: "Hi!Town Legend",
    },
    guestPreviewBadge: "Explorer Preview",
    guestPreviewTitle: "Unlock Explorer XP, Achievements & Town Passport",
    guestPreviewBody: "Register a free Hi!Town account to earn verified XP, collect Town Passport stamps across Malaysia, and sync your favourites automatically.",
    guestPreviewCta: "Register / Sign in to unlock",
    guestPreviewMilestonesHint: "Preview milestones below — sign in to start earning verified progress.",
    errorInvalidEmail: "Please enter a valid email address.",
    errorShortPassword: "Please use a password with at least 8 characters.",
    errorCaptchaRequired: "Please complete the quick security verification first.",
    errorCaptchaExpired: "Security verification expired. Please complete it again.",
    errorCaptchaFailed: "Security verification could not load. Check your connection and retry.",
    retryCaptchaCta: "Retry",
    errorGeneric: "Could not complete request right now. Please try again.",
    lastSyncedLabel: (time) => `Last saved ${time}`,
  },
  gamification: {
    missionsTitle: "Discovery Missions",
    missionsSubtitle: "Explore real local shops & items online to earn non-financial Explorer XP.",
    missionsCompletedCount: (done, total) => `${done}/${total} completed`,
    missionCompletedBadge: "Completed",
    missionInProgressBadge: "Active",
    missionActionCta: "Explore",
    missionCompletedToast: (title, xp) => `Mission complete: ${title} (+${xp} XP)`,
    xpGainLabel: (xp) => `+${xp} XP`,
    nextLevelLabel: (level, title) => `Next: Level ${level} · ${title}`,
    xpToNextLabel: (xp) => `${xp} XP to next level`,
    maxLevelBadge: "Max Explorer Level",
    earnedAchievementsTitle: "Earned Achievements",
    upcomingAchievementsTitle: "Upcoming Achievements",
    noEarnedAchievementsYet: "Browse local shops and products while signed in to unlock your first achievement.",
    allAchievementsUnlocked: "Every active achievement unlocked!",
    viewAllMissionsCta: "View missions & passport",
    noEligibleMissionsNote: "New missions unlock automatically as more local shops publish in this town.",
    nonFinancialFootnote: "Explorer XP & badges celebrate local discovery and carry no monetary value.",
  },
  aiDiscovery: {
    badge: "Hi!Town AI",
    title: "Ask Hi!Town AI",
    subtitle: (townName) =>
      `Tell me what you're craving or your budget in ${townName} — grounded in real Hi!Town listings.`,
    exploreToggleOpen: "Ask Hi!Town AI",
    exploreToggleClose: "Hide AI",
    inputPlaceholder: "e.g. Find breakfast below RM15, or chicken rice nearby...",
    sendCta: "Ask",
    cancelCta: "Cancel",
    loadingText: "Checking live Hi!Town shops & menus...",
    newChatCta: "New chat",
    budgetLabel: "Budget:",
    budgetAny: "Any",
    budgetUnderRm: (rm) => `≤ RM${rm}`,
    suggestedTitle: "Try asking",
    suggestedPrompts: [
      "Find breakfast below RM15",
      "Where can I eat chicken rice nearby?",
      "Find food for a family of four with RM50",
      "Recommend something different from my usual favourites",
    ],
    merchantsHeading: "Recommended shops",
    productsHeading: "Recommended items",
    viewShopCta: "View shop",
    viewItemCta: "View menu",
    estimatedBudgetBadge: "Estimated Budget",
    estimatedTotalLabel: (totalFormatted, budgetRm) =>
      `Est. ${totalFormatted} within RM${budgetRm} budget`,
    followUpTitle: "Follow up",
    groundedFootnote:
      "Recommendations use verified Hi!Town catalog data. Final availability & delivery fees are confirmed by merchants.",
    errorUnavailableTitle: "Hi!Town AI is temporarily unavailable",
    errorUnavailableBody:
      "You can retry in a moment or browse all local shops and menus directly in Explore.",
    retryCta: "Try again",
    browseExploreCta: "Browse Explore",
    cancelledNotice: "Request cancelled.",
    signInRequiredTitle: "Sign in to use Hi!Town AI",
    signInRequiredBody:
      "Create or sign in to a free Hi!Town account to ask AI for personalized local food & shop recommendations. Guests can browse all shops freely in Explore.",
    signInCta: "Sign in / Create account",
    disabledTitle: "Hi!Town AI is not enabled yet",
    disabledBody:
      "AI discovery is currently switched off while we prepare controlled rollout. All local shops, menus, and search in Explore work normally.",
    quotaReachedTitle: "Daily AI discovery limit reached",
    concurrencyBusyTitle: "One AI search at a time",
    voice: {
      speakCta: "Speak",
      stopListeningCta: "Stop",
      cancelListeningCta: "Cancel",
      listeningLabel: (langLabel) => `Listening (${langLabel})…`,
      listeningHint: "Speak clearly in one short sentence, then tap Stop.",
      reviewBeforeSendHint: "Check or edit your question above, then tap Ask to send.",
      spokenLanguageLabel: "Voice language:",
      languageNames: {
        en: "English",
        bm: "Bahasa Melayu",
        zh: "中文",
      },
      disclosureTitle: "Before using voice input",
      disclosureBody:
        "Hi!Town measures microphone levels on this device. Your browser may send speech to its recognition service. Hi!Town does not record, store or upload audio. Only the text you review and send goes to Hi!Town AI.",
      disclosureContinueCta: "Continue & speak",
      disclosureTypeInsteadCta: "Type instead",
      privacyFootnote:
        "Audio levels stay on this device. Your browser may use an online speech service. Hi!Town AI only receives the text you send.",
      unsupportedNotice:
        "Voice input isn't supported in this browser. You can type your question normally anytime.",
      errorPermissionDenied:
        "Microphone access wasn't allowed. You can enable microphone permission in your browser settings or type your question instead.",
      errorNoMicrophone:
        "No microphone was found on this device. Please check your device settings or type your question.",
      errorNoSpeech:
        "We didn't catch any speech. Try speaking a bit closer to the microphone, or type your question.",
      errorTimeout:
        "Listening timed out before a question was captured. Tap Speak to try again or type your question.",
      errorNetwork:
        "Voice recognition couldn't connect right now. Check your connection and try again, or type your question.",
      errorLanguageNotSupported:
        "Your browser's speech service doesn't support this spoken language. Try switching voice language or typing instead.",
      errorInterrupted:
        "Voice listening was interrupted. Tap Speak to try again or type your question.",
      errorGeneric:
        "Couldn't capture voice right now. Please try again or type your question normally.",
      cancelledNotice: "Voice input cancelled. No AI quota was used.",
      listenCta: "Listen",
      stopSpeakingCta: "Stop",
      replayCta: "Replay",
      speakingStatus: "Reading reply aloud…",
      playbackUnavailableNotice: "Spoken playback isn't supported in this browser.",
      playbackNoMatchingVoiceNotice: (langLabel) =>
        `No ${langLabel} voice is available on this device. You can read the reply above.`,
      playbackErrorNotice: "Couldn't play the spoken reply right now.",
    },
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
    EVENT_NOT_FOUND: "This community event is unavailable or has been removed.",
    VALIDATION_ERROR: "Please check your contact details and selected items, then try again.",
    INTERNAL_ERROR: "Something went wrong on our side. Please try again in a moment.",
  },
  events: {
    happeningInTownTitle: "Happening in Town",
    happeningInTownSubtitle: (townName) => `Reviewed community activities & public events in ${townName}`,
    seeAllEvents: "See all events",
    directoryTitle: "Community Events",
    directorySubtitle: (townName) => `Upcoming public activities in ${townName}`,
    policyExplanation:
      "Discover genuine community activities, local markets, festivals, workshops and public events reviewed by Hi!Town.",
    communityPolicyLink: "Community Event Policy",
    submissionTermsLink: "Event Submission Terms",
    organizerPromptTitle: "Organizing a community event? Submit your event for review.",
    organizerPromptBody:
      "Open to verified organizers hosting genuine public community activities (no personal gatherings or single-shop promotions). All listings require Operator review and approval in Niaga AI before going live.",
    organizerSubmitCta: "Submit via Niaga AI",
    organizerRegisterCta: "Register on Niaga AI",
    organizerGuideNote:
      "Existing organizers: submit from your Niaga AI Admin dashboard (Hi!Town Marketplace → Hi!Town Events).",
    organizerNewNote:
      "New organizers: register through Niaga AI onboarding first, then submit your event for review.",
    searchPlaceholder: "Search markets, workshops, festivals, venues...",
    dateFromLabel: "From",
    dateToLabel: "To",
    clearFilters: "Reset filters",
    loadMore: "Load more events",
    loadingMore: "Loading more...",
    initialLoading: "Checking upcoming community events...",
    emptyTitle: (townName) => `No upcoming community events in ${townName} yet`,
    emptyBody:
      "Check back soon for reviewed local markets, workshops, festivals, and neighborhood gatherings.",
    emptyFilteredTitle: "No matching events found",
    emptyFilteredBody: "Try clearing a filter, adjusting the date range, or searching another keyword.",
    errorTitle: "Community events are temporarily unavailable",
    errorBody: "We couldn't fetch the latest community events right now. Please try again shortly.",
    networkErrorTitle: "Connection interrupted",
    networkErrorBody: "Check your internet connection and tap retry to load community events.",
    cursorExpiredBody: "This event list refreshed. Tap retry to load the latest page.",
    retryCta: "Try again",
    disabledTitle: "Community Events are not enabled yet",
    disabledBody:
      "Hi!Town is preparing moderated community event discovery. Explore local shops and food in your town in the meantime.",
    backToHome: "Back to Home",
    backToEvents: "All Events",
    unavailableTitle: "Event unavailable",
    unavailableBody:
      "This community event may have ended, been cancelled, withdrawn, or is no longer available in this town.",
    devPreviewBadge: "Local Dev Preview",
    multiDayBadge: "Multi-day",
    statusScheduled: "Upcoming",
    statusOngoing: "Happening Now",
    statusEnded: "Ended",
    feeLabel: "Participation Fee",
    feeFree: "Free",
    feeNotSpecified: "Fee not specified",
    dateAndTimeLabel: "Date & Time (Malaysia)",
    venueLabel: "Venue",
    organizerLabel: "Organized by",
    descriptionLabel: "About this event",
    accessibilityLabel: "Accessibility",
    nearbyFacilitiesLabel: "Nearby Facilities",
    contactOrganizerLabel: "Organizer Contact",
    contactNotProvided: "No public phone or WhatsApp contact listed by the organizer.",
    callOrganizer: "Call",
    whatsappOrganizer: "WhatsApp",
    getDirections: "Directions",
    shareEvent: "Share",
    linkCopied: "Link copied",
    directArrangementNote:
      "Informational community listing only. Attendance, inquiries, and any participation fees are arranged directly with the organizer. Hi!Town does not sell tickets, collect payments, or guarantee seating.",
    reportEventLink: "Report this event",
    allCategories: "All types",
    categories: {
      market: "Market",
      festival: "Festival",
      workshop: "Workshop",
      community: "Community",
      other: "Other",
    },
    timeframes: {
      all: "All upcoming",
      now: "Happening Now",
      today: "Today",
      tomorrow: "Tomorrow",
      weekend: "This Weekend",
      week: "Next 7 Days",
    },
    rankingTiers: {
      happening_now: "Happening Now",
      today: "Today",
      tomorrow: "Tomorrow",
      this_weekend: "This Weekend",
      coming_up_7d: "Coming Up",
      upcoming: "Upcoming",
      ended: "Ended",
    },
  },
  location: {
    findNearby: "Find nearby",
    nearbyActive: "Nearby on",
    useMyLocation: "Use my location",
    refreshLocation: "Refresh location",
    clearLocation: "Clear location",
    locating: "Checking location…",
    tryAgain: "Try again",
    browseManually: "Browse manually",
    discoverMode: "Discover",
    nearbyMode: "Nearby",
    nearbyModeTitle: (townName) => `Nearby in ${townName}`,
    nearbyModePromptTitle: "Find shops closer to you",
    nearbyModePromptBody: (townName) =>
      `Share your current location for this session to sort ${townName} outlets by approximate straight-line distance.`,
    sessionPrivacyNote:
      "Used only in this browser session to calculate approximate distances. Never saved or shared.",
    approximateNote: "Approximate straight-line distance",
    distanceFilterLabel: "Distance",
    withinKm: (km) => `Within ${km} km`,
    anyDistance: "Any distance",
    lowAccuracyNote: (accuracyMeters) =>
      `Location accuracy is approximate (~${Math.round(accuracyMeters)} m). Distances may vary slightly.`,
    staleLocationNote:
      "Your location reading is over 10 minutes old. Tap Refresh location for an updated distance.",
    unknownLocationSectionTitle: "Outlets without published coordinates",
    unknownLocationSectionNote:
      "These outlets are still active in this town, but their exact map pin is not published yet.",
    unknownLocationBadge: "Distance unavailable",
    noOutletsWithinRadius: (km, townName) =>
      `No outlets with published coordinates were found within ${km} km in ${townName}.`,
    showAnyDistance: "Show any distance",
    errorDenied:
      "Location permission was not granted. You can keep browsing manually or enable location access in your browser settings.",
    errorUnavailable:
      "We couldn't get a location fix right now. Try moving near a window or browse shops manually.",
    errorTimeout:
      "Checking your location took too long. Tap Try again or continue browsing manually.",
    errorUnsupported:
      "Location services aren't available in this browser. You can still browse all shops by town.",
    errorOffline:
      "You appear to be offline. Reconnect or try again when signal improves.",
    areYouNearTown: (townName, distanceKm) =>
      `Are you near ${townName}? (~${Math.max(1, Math.round(distanceKm))} km away)`,
    switchTownCta: (townName) => `Switch to ${townName}`,
    stayHereCta: "Stay here",
    suggestedTownComingSoonNote: (townName) =>
      `${townName} is listed as Coming Soon — live local shops are not open there yet.`,
    suggestedTownSuspendedNote: (townName) =>
      `${townName} is temporarily paused for live browsing right now.`,
    locationSectionTitle: "Location & Directions",
    addressUnavailable: "Public street address has not been provided for this outlet yet.",
    getDirections: "Get Directions",
    directionsUnavailable: "Directions are unavailable until a public address or map pin is published.",
    verificationUnverified: "Unverified",
    verificationMerchantDeclared: "Merchant declared",
    verificationIndependentlyVerified: "Independently verified",
    addressVerifiedCoordsMissingNote:
      "Public address is recorded, but exact map pin coordinates are not published yet.",
    recordedOn: (date) => `Updated ${date}`,
    accessibilitySectionTitle: "Accessibility",
    accessibilityDisclaimer:
      "Shown from merchant declarations or independent checks when available. Information may change — please confirm specific needs directly with the outlet.",
    accessibilityYes: "Yes",
    accessibilityNo: "No",
    accessibilityUnknown: "Information not provided",
    accessibilityNoneDisclosed:
      "Accessibility information has not been provided for this outlet yet.",
    accessibilityUndisclosedToggle: (count) => `${count} items without information provided`,
    accessibilityLabels: {
      wheelchair_accessible_entrance: "Wheelchair-accessible entrance",
      wheelchair_accessible_seating: "Wheelchair-accessible seating",
      accessible_toilet: "Accessible toilet",
      step_free_access: "Step-free access",
      oku_parking: "OKU parking",
      family_friendly_facilities: "Family-friendly facilities",
      baby_changing_facilities: "Baby changing facilities",
    },
    facilitiesSectionTitle: "Nearby Facilities",
    facilitiesNoneDisclosed:
      "Onsite or nearby facility details have not been provided for this outlet yet.",
    facilitiesDisclaimer:
      "Facility details come from merchant declarations or independent checks and may change. Surau information does not indicate halal certification or business ownership.",
    onsiteBadge: "Onsite",
    nearbyBadge: "Nearby",
    distanceFromOutlet: (compactDist) => `${compactDist} from outlet`,
    facilityDirectionsCta: "Directions",
    facilityDirectionsUnavailable: "Map pin not provided",
    facilityTypes: {
      onsite_surau: "Onsite surau",
      nearby_surau: "Nearby surau",
      public_parking: "Public parking",
      accessible_parking: "Accessible parking",
      nearby_public_toilets: "Nearby public toilets",
    },
    filtersToggleLabel: "Facilities & accessibility",
    clearFacilityFilters: "Clear facility filters",
    noFacilityMatchesTitle: "No outlets match these facility or accessibility filters",
    noFacilityMatchesBody:
      "Only outlets with explicitly disclosed details are shown for these filters. Try clearing one or more filters to see all shops in this town.",
    filterChips: {
      surau: "Surau (onsite / nearby)",
      parking: "Parking info",
      nearby_public_toilets: "Nearby public toilets",
      wheelchair_accessible_entrance: "Wheelchair entrance",
      step_free_access: "Step-free access",
      accessible_toilet: "Accessible toilet",
      oku_parking: "OKU parking",
      family_friendly_facilities: "Family-friendly",
      baby_changing_facilities: "Baby changing",
      wheelchair_accessible_seating: "Wheelchair seating",
    },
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
    selectTownSubtitle: "Teroka bandar di kesemua 13 negeri Malaysia & 3 Wilayah Persekutuan.",
    items: "item",
    item: "item",
    estimatedSubtotal: "Anggaran Jumlah",
    merchantQuotedFee: "Sebut harga peniaga",
    clear: "Kosongkan",
    imageUnavailable: "Foto tidak tersedia",
    loadingPhoto: "Memuatkan foto…",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "Teringin kopi, roti bakar atau kuih segar?",
    categoriesTitle: "Terokai bandar anda",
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
    subtitle: "Kombo tempatan dan kegemaran pagi sekitar bandar anda",
    townPicksBadge: "Sorotan Lokal",
    featuredPicksTitle: "Pilihan Kejiranan Hari Ini",
    neighborhoodHighlights: "Mengapa warga tempatan suka",
    addToRequest: "Tambah ke Permintaan",
    noDealsYetTitle: (townName) => `Tiada tawaran khas di ${townName} buat masa ini`,
    noDealsYetBody: (townName, shopCount) =>
      `${shopCount} kedai langsung di ${townName} tersedia untuk dilayari sekarang. Lihat menu penuh di Teroka!`,
    browseLiveMenuCta: "Lihat Menu Langsung",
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
  merchant: {
    ctaLabel: "Sertai Sebagai Peniaga",
    meCardBadge: "0% Komisen Hi!Town",
    meCardTitle: "Ada kedai tempatan di bandar ini?",
    meCardDesc:
      "Sambungkan katalog Niaga AI anda ke Hi!Town supaya pelanggan berhampiran mudah menemui menu anda dan menghantar permintaan terus.",
    meCardCta: "Sertai Sebagai Peniaga",
    homeBannerBadge: "Untuk Peniaga Lokal",
    homeBannerTitle: "Senaraikan kedai kejiranan anda di Hi!Town",
    homeBannerDesc:
      "0% komisen transaksi pasaran Hi!Town. Urus menu anda di Niaga AI serta atur bayaran dan pengambilan terus bersama pelanggan.",
    homeBannerCta: "Sertai Sebagai Peniaga",
    emptyTownPrompt: (townName) =>
      `Memiliki kedai di ${townName}? Jadilah antara peniaga tempatan terawal yang muncul di Hi!Town.`,
    emptyTownComingSoonPrompt: (townName) =>
      `Ada kedai di ${townName}? Daftar awal melalui Niaga AI sementara kami membuat persediaan untuk bandar anda.`,
    emptyTownCta: "Sertai Sebagai Peniaga",
    pageBadge: "Hi!Town untuk Peniaga Lokal",
    heroTitle: "Bandar anda. Pelanggan anda. Perniagaan anda.",
    heroSubtitle:
      "Sertai Hi!Town dan perkenalkan produk anda kepada pelanggan dalam komuniti tempatan anda.",
    heroPrimaryCta: "Sertai Hi!Town",
    heroSecondaryCta: "Sudah guna Niaga AI? Aktifkan penyenaraian anda.",
    townSectionTitle: "Pilih bandar kedai anda",
    townLiveNotice: (townName) =>
      `${townName} ialah bandar pelancaran aktif kami. Kedai yang layak dan menerbitkan saluran Hi!Town di Niaga AI boleh dipaparkan terus di sini.`,
    townComingSoonNotice: (townName) =>
      `${townName} belum dibuka untuk paparan awam lagi. Peniaga tempatan masih boleh mendaftar awal melalui Niaga AI—cawangan akan dipaparkan apabila bandar dibuka dan syarat kelayakan dipenuhi.`,
    townPickerHint: "Bandar pilihan anda akan disertakan dalam pautan pendaftaran Niaga AI di bawah.",
    benefitsTitle: "Mengapa peniaga lokal menyertai Hi!Town",
    benefitsSubtitle: "Penemuan tempatan yang ringkas tanpa sistem produk berganda",
    benefits: [
      {
        id: "zero-commission",
        title: "0% komisen transaksi Hi!Town",
        description:
          "Hi!Town mengenakan 0% komisen transaksi pasaran ke atas permintaan pelanggan yang dihantar melalui aplikasi.",
      },
      {
        id: "local-discovery",
        title: "Penemuan produk & kedai setempat",
        description:
          "Mudahkan warga bandar berhampiran melihat hidangan, roti segar, hasil tempatan atau barangan harian anda dari telefon mereka.",
      },
      {
        id: "single-catalog",
        title: "Menu diurus terus di Niaga AI",
        description:
          "Kemas kini produk, harga, pilihan dan ketersediaan sekali sahaja di Niaga AI—tiada sistem pengurusan produk pendua.",
      },
      {
        id: "cashier-inquiries",
        title: "Permintaan diurus di Niaga AI Cashier",
        description:
          "Pertanyaan pelanggan dari Hi!Town terus masuk ke aliran kerja Niaga AI Cashier supaya pasukan anda dapat membalas dengan cepat.",
      },
      {
        id: "direct-arrangement",
        title: "Bayaran & penghantaran diatur terus",
        description:
          "Sahkan butiran akhir, terima bayaran, dan atur ambil sendiri atau penghantaran kedai terus bersama pelanggan anda.",
      },
    ],
    termsNoteTitle: "Makluman penting",
    termsNoteBody:
      "Hi!Town mengenakan 0% komisen transaksi pasaran. Terma langganan Niaga AI serta syarat kelayakan dan penerbitan cawangan tetap terpakai. Hi!Town tidak menjamin jumlah jualan atau menawarkan langganan Niaga AI percuma.",
    pathsTitle: "Dua cara untuk bermula",
    pathsSubtitle: "Pilih laluan yang sesuai dengan kedai anda hari ini",
    newMerchantBadge: "Baharu di Niaga AI",
    newMerchantTitle: "Daftar perniagaan saya",
    newMerchantDesc:
      "Belum mempunyai akaun peniaga Niaga AI? Daftar ruang kerja perniagaan anda di Niaga AI dahulu, kemudian sediakan katalog dan saluran jualan Hi!Town anda.",
    newMerchantCta: "Daftar perniagaan saya",
    newMerchantExternalHint: (townName) => `Membuka niagaai.my dalam tab baharu (${townName})`,
    newMerchantConfirmNote:
      "Pendaftaran perniagaan, penyediaan akaun dan pengendalian parameter bandar disahkan terus oleh Niaga AI.",
    existingMerchantBadge: "Peniaga Niaga AI Sedia Ada",
    existingMerchantTitle: "Sudah guna Niaga AI? Aktifkan Hi!Town",
    existingMerchantDesc:
      "Tidak perlu akaun baharu. Aktifkan Hi!Town terus dari ruang kerja peniaga Niaga AI sedia ada anda:",
    existingMerchantSteps: [
      "Log masuk ke ruang kerja Niaga AI sedia ada anda.",
      "Buka Admin → Selling Methods → Konfigurasi Hi!Town.",
      "Pilih cawangan dan produk anda.",
      "Sahkan maklumat hubungan awam anda.",
      "Terbitkan cawangan anda.",
      "Aktifkan pertanyaan pelanggan apabila sedia.",
    ],
    existingMerchantSecurityNote:
      "Demi keselamatan anda, jangan masukkan kata laluan Niaga AI anda di dalam Hi!Town. Semua log masuk peniaga, suntingan katalog dan penerbitan kekal di dalam Niaga AI.",
    publicListingLabel: "Format pautan awam kedai anda",
    publicListingHint:
      "Selepas cawangan diterbitkan di Niaga AI, pelanggan boleh membuka dan berkongsi halaman kedai anda terus di:",
    howItWorksTitle: "Cara ia berfungsi",
    howItWorksSubtitle: "Dari pendaftaran hingga menerima permintaan pelanggan dalam 3 langkah",
    howItWorksSteps: [
      {
        title: "Daftar atau sambung di Niaga AI",
        description:
          "Daftar perniagaan baharu di Niaga AI atau aktifkan saluran Hi!Town dalam ruang kerja Niaga AI sedia ada anda.",
      },
      {
        title: "Sediakan & terbitkan produk anda",
        description:
          "Pilih cawangan, senarai menu, waktu operasi dan nombor hubungan awam terus daripada katalog Niaga AI anda.",
      },
      {
        title: "Terima permintaan pelanggan tempatan",
        description:
          "Permintaan pelanggan masuk ke Niaga AI Cashier. Pengesahan, bayaran serta ambil sendiri atau penghantaran diatur terus bersama pelanggan.",
      },
    ],
    faqTitle: "Soalan lazim",
    faqSubtitle: "Jawapan jelas sebelum anda menyertai",
    faqs: [
      {
        question: "Adakah Hi!Town mengenakan komisen transaksi?",
        answer:
          "Tidak. Hi!Town mengenakan 0% komisen transaksi pasaran ke atas pertanyaan pelanggan. Terma langganan Niaga AI dan syarat kelayakan cawangan tetap terpakai.",
      },
      {
        question: "Adakah saya perlukan akaun Niaga AI untuk menyertai Hi!Town?",
        answer:
          "Ya. Niaga AI ialah sumber tunggal bagi akaun peniaga, cawangan, katalog, harga, ketersediaan dan pengendalian pertanyaan Cashier—jadi anda tidak perlu mengurus dua sistem produk berasingan.",
      },
      {
        question: "Saya sudah menggunakan Niaga AI. Bagaimana cara sertai Hi!Town?",
        answer:
          "Log masuk ke ruang kerja peniaga Niaga AI anda, pergi ke Admin → Selling Methods, tetapkan saluran jualan Hi!Town, pilih cawangan dan produk, sahkan maklumat hubungan awam, lalu terbitkan cawangan apabila layak.",
      },
      {
        question: "Bagaimanakah saya menerima permintaan pelanggan?",
        answer:
          "Permintaan yang dihantar melalui Hi!Town akan masuk terus ke Niaga AI Cashier supaya pasukan anda boleh menyemak dan menghubungi pelanggan dengan segera.",
      },
      {
        question: "Bagaimana bayaran dan penghantaran diuruskan?",
        answer:
          "Bayaran serta ambil sendiri atau penghantaran kedai diatur secara langsung antara peniaga dan pelanggan. Hi!Town tidak memegang dana bayaran atau memaksa kurier pihak ketiga.",
      },
      {
        question: "Bandar manakah yang disokong?",
        answer:
          "Hi!Town bermula secara aktif di Batu Pahat, Johor. Peniaga di bandar Johor berhampiran seperti Yong Peng, Kluang dan Muar boleh mendaftar awal melalui Niaga AI, dan cawangan akan dipaparkan apabila bandar dilancarkan serta syarat penerbitan dipenuhi.",
      },
    ],
    bottomCtaTitle: "Bersedia menyambut lebih ramai pelanggan kejiranan?",
    bottomCtaSubtitle:
      "Mulakan pendaftaran perniagaan anda di Niaga AI atau aktifkan Hi!Town melalui Selling Methods dalam ruang kerja sedia ada anda.",
    bottomBackHome: "Kembali ke Utama Hi!Town",
  },
  states: {
    initialLoading: "Memuatkan kedai tempatan…",
    backgroundRefreshing: "Mengemas kini menu terkini…",
    networkErrorTitle: "Tidak dapat menyambung ke Hi!Town sekarang",
    networkErrorBody:
      "Sila semak sambungan internet anda dan tekan Cuba Lagi untuk memuat semula kedai tempatan.",
    catalogUnavailableTitle: "Katalog tidak tersedia buat sementara waktu",
    catalogUnavailableBody:
      "Penyegerakan kedai langsung sedang tergendala seketika. Sila cuba lagi sebentar lagi.",
    retryCta: "Cuba Lagi",
    loadingOptions: "Memuatkan pilihan item…",
    loadingInquiry: "Memuatkan status permintaan anda…",
  },
  pwa: {
    meAppExperienceTitle: "Pengalaman Aplikasi",
    installTitle: "Pasang Hi!Town",
    installCta: "Pasang Hi!Town",
    installShortCta: "Pasang",
    installBannerTitle: "Tambah Hi!Town ke Skrin Utama",
    installBannerBody: "Buka kedai Batu Pahat lebih pantas dalam mod aplikasi skrin penuh.",
    installedBadge: "Dipasang",
    installedDesc: "Anda sedang menggunakan Hi!Town dalam mod aplikasi yang dipasang.",
    meInstallDesc:
      "Tambah Hi!Town ke skrin utama anda untuk akses satu sentuhan dan pengalaman beli-belah mudah alih lebih lancar.",
    meInstallBrowserHint:
      "Untuk memasang, buka menu pelayar anda dan pilih \"Pasang aplikasi\" atau \"Tambah ke Skrin Utama\".",
    dismissCta: "Nanti dulu",
    laterCta: "Kemudian",
    iosSheetTitle: "Pasang Hi!Town pada iOS",
    iosSheetSubtitle: "Ikuti 3 langkah ringkas ini untuk menambah Hi!Town ke Skrin Utama anda:",
    iosStep1Title: "Buka menu Kongsi (Share)",
    iosStep1Safari: "Tekan ikon Kongsi (petak dengan anak panah ke atas) pada bar bawah atau atas Safari.",
    iosStep1Chrome: "Tekan ikon Kongsi di bahagian kanan atas bar alamat Chrome.",
    iosStep1Other:
      "Tekan menu Kongsi pelayar anda (atau buka Hi!Town di Safari jika pilihan \"Add to Home Screen\" tiada).",
    iosStep2Title: "Pilih \"Add to Home Screen\"",
    iosStep2Body: "Tatal ke bawah pada menu kongsi dan pilih \"Add to Home Screen\".",
    iosStep3Title: "Sahkan pemasangan",
    iosStep3Body: "Tekan \"Add\" di penjuru kanan atas untuk meletakkan Hi!Town di Skrin Utama anda.",
    iosGotItCta: "Faham",
    statusOnline: "Dalam Talian",
    statusOffline: "Luar Talian",
    versionTitle: "Versi & Kemas Kini Aplikasi",
    checkUpdateCta: "Semak kemas kini",
    updateNowCta: "Kemas kini sekarang",
    updateReadyTitle: "Versi baharu Hi!Town tersedia",
    updateReadyBody: "Muat semula dengan selamat untuk mendapatkan penambahbaikan terkini.",
    updateDeferredNote:
      "Selesaikan atau simpan permintaan semasa anda sebelum memuat semula untuk mengemas kini.",
    upToDateNote: "Anda sedang menggunakan versi Hi!Town terkini.",
    updateCheckUnavailable: "Semakan kemas kini tidak tersedia dalam pelayar ini buat masa ini.",
    notificationsTitle: "Notifikasi Permintaan",
    notificationsComingSoonDesc:
      "Kemas kini notifikasi untuk permintaan Hi!Town akan hadir dalam kemas kini akan datang. Buat masa ini, semak status langsung di tab Permintaan.",
    offlineBannerText: "Anda di luar talian — menu langsung akan dikemas kini apabila disambung semula.",
    backOnlineText: "Kembali dalam talian — memuat semula senarai bandar terkini…",
    offlinePageTitle: "Anda sedang berada di luar talian",
    offlinePageBody:
      "Sambung semula internet untuk melayari menu kejiranan langsung dan menghantar permintaan kepada kedai tempatan.",
    offlineFreshnessNote:
      "Bagi memastikan harga dan stok tepat, Hi!Town tidak memaparkan menu lapuk sebagai terkini semasa luar talian.",
    offlineRetryCta: "Cuba Lagi",
    offlineGoMeCta: "Buka Saya & Tetapan Aplikasi",
  },
  nationwide: {
    activeBadge: "Aktif",
    comingSoonBadge: "Akan datang",
    suspendedBadge: "Dijeda",
    selectorSubtitle: "Cari mengikut bandar, negeri atau poskod 5 digit di kesemua 13 negeri & 3 Wilayah Persekutuan.",
    searchPlaceholder: "Cari bandar, negeri atau poskod (cth. 83000)...",
    recentTownsTitle: "Baru dilihat",
    statesTitle: "Lihat mengikut Negeri & Wilayah Persekutuan",
    federalTerritoriesTag: "Wilayah Persekutuan",
    useMyLocationCta: "Guna lokasi saya",
    locatingCta: "Menyemak lokasi…",
    locationUnsupported: "Perkhidmatan lokasi tidak disokong oleh pelayar ini.",
    locationDenied: "Akses lokasi ditolak. Anda boleh mencari mengikut nama bandar atau poskod bila-bila masa.",
    locationNotInMalaysia: "Kami tidak menemui bandar Malaysia yang berhampiran dengan lokasi semasa anda.",
    locationSuggestedLabel: (townName, stateName, distanceKm) =>
      `Cadangan terdekat: ${townName}, ${stateName} (~${Math.max(1, Math.round(distanceKm))} km)`,
    useSuggestedCta: "Pilih bandar",
    noTownMatchesTitle: "Tiada bandar sepadan ditemui",
    noTownMatchesBody: "Cuba cari nama bandar lain, negeri, atau poskod 5 digit Malaysia yang sah.",
    postcodeMatchedLabel: (postcode) => `Poskod ${postcode}`,
    comingSoonTitle: (townName) => `${townName} akan datang tidak lama lagi!`,
    comingSoonBody: (townName, stateName) =>
      `Hi!Town belum melancarkan belian langsung di ${townName}, ${stateName} lagi. Peniaga tempatan boleh mendaftar awal melalui Niaga AI, atau anda boleh tukar ke bandar aktif hari ini.`,
    suspendedTitle: (townName) => `${townName} dijeda buat sementara waktu`,
    suspendedBody: (townName, stateName) =>
      `Belian langsung di ${townName}, ${stateName} sedang dijeda sementara untuk penyelenggaraan atau kemas kini. Sila semak semula nanti atau tukar ke bandar aktif lain.`,
    switchTownCta: "Tukar Bandar",
    becomeMerchantInTownCta: "Sertai Sebagai Peniaga",
    switchTownCartTitle: "Tukar bandar & kosongkan senarai permintaan?",
    switchTownCartBody: (currentTown, nextTown, itemCount) =>
      `Senarai permintaan anda mempunyai ${itemCount} item dari ${currentTown}. Menukar ke ${nextTown} akan mengosongkan troli supaya item kekal dalam satu bandar.`,
    switchTownCartConfirm: "Kosongkan & tukar bandar",
    switchTownCartCancel: "Kekalkan bandar semasa",
    switchTownInquiriesSafeNote: "Permintaan yang telah dihantar dan sejarah jejak anda kekal disimpan selamat.",
    allCategoriesLabel: "Semua Kategori",
    businessCategoryLabel: "Kategori",
    changeTownCta: "Tukar Bandar",
    selectedTownLabel: "Bandar dipilih",
    townSuspendedNotice: (townName) =>
      `${townName} dijeda sementara untuk belian langsung. Peniaga masih boleh mendaftar atau menyediakan katalog di Niaga AI.`,
    freePlanBadge: "Tawaran Permulaan Niaga AI Disahkan",
    freePlanTitle: "Mula dengan Pelan Percuma Niaga AI",
    freePlanRm0Label: "Pelan permulaan RM0/bulan",
    freePlanOutletsLabel: (count) => `Termasuk ${count} cawangan aktif`,
    freePlanProductMgmt: "Pengurusan produk dalam Niaga AI",
    freePlanCashier: "Cashier untuk permintaan pelanggan dalam Niaga AI",
    freePlanDirectOrdering: "Pesanan terus bersama pelanggan",
    freePlanCommissionLabel: "0% komisen pasaran Hi!Town",
    postalParentBadge: "Lokaliti pos",
    postalParentTitle: (localityName) => `${localityName} memerlukan pemilihan bandar`,
    postalParentBody: (localityName, parentName) =>
      `${localityName} ialah lokaliti pos di bawah ${parentName}, bukan destinasi pasaran Hi!Town berasingan. Pilih ${parentName} atau pilih bandar Malaysia lain untuk meneruskan.`,
    postalParentSelectParentCta: (parentName) => `Pilih ${parentName}`,
    postalParentMerchantNotice: (localityName, parentName) =>
      `${localityName} ialah lokaliti pos di bawah ${parentName}. Sila pilih bandar rasmi Hi!Town (seperti ${parentName}) sebelum mendaftar cawangan anda.`,
    aliasMatchedLabel: (alias) => `Juga dikenali sebagai ${alias}`,
    districtMatchedLabel: (district) => `Daerah: ${district}`,
  },
  personalization: {
    save: "Simpan",
    saved: "Disimpan",
    removeSaved: "Buang",
    savedToFavourites: "Disimpan ke kegemaran",
    removedFromFavourites: "Dibuang daripada kegemaran",
    saveMerchantAria: (name) => `Simpan ${name} ke kegemaran`,
    unsaveMerchantAria: (name) => `Buang ${name} daripada kegemaran`,
    saveProductAria: (name) => `Simpan ${name} ke kegemaran`,
    unsaveProductAria: (name) => `Buang ${name} daripada kegemaran`,
    yourFavouritesTitle: "Kegemaran Anda",
    yourFavouritesSubtitle: "Kedai dan pilihan lokal langsung yang disimpan pada peranti ini",
    continueExploringTitle: "Terus Meneroka",
    continueExploringSubtitle: "Pilihan menu segar daripada kedai yang baru anda lawati",
    recentlyViewedTitle: "Baru Dilihat",
    recentlyViewedSubtitle: "Kembali pantas ke item yang baru anda semak",
    recommendedTitle: "Disyorkan untuk Anda",
    recommendedSubtitle: "Dipadankan dengan item yang anda lihat dan simpan di bandar ini",
    discoverNewTitle: "Temui Sesuatu yang Baharu",
    discoverNewSubtitle: "Pilihan lokal tersedia yang belum pernah anda terokai",
    myHiTownTitle: "Hi!Town Saya",
    myHiTownSubtitle: "Ringkasan penerokaan lokal anda pada peranti ini",
    savedMerchantsTitle: "Kedai Disimpan",
    savedProductsTitle: "Produk Disimpan",
    recentlyViewedHubTitle: "Baru Dilihat",
    myRequestsHubTitle: "Permintaan Saya",
    myRequestsHubSubtitle: "Jejak balasan peniaga dan buka pautan pertanyaan peribadi",
    openRequestsCta: "Buka Permintaan",
    privacySettingsTitle: "Tetapan Privasi",
    localOnlyPrivacyNote:
      "Kegemaran, sejarah baru dilihat, cop Pasport Bandar dan pilihan disimpan secara lokal pada peranti ini sahaja (localStorage) — tiada akaun diperlukan.",
    clearBrowsingHistoryCta: "Kosongkan sejarah carian",
    clearBrowsingHistoryDone: "Sejarah baru dilihat dikosongkan.",
    clearPersonalizationCta: "Kosongkan Data Pemperibadian",
    clearPersonalizationDone: "Data pemperibadian dikosongkan. Sejarah permintaan anda kekal selamat.",
    inquiriesPreservedNote:
      "Mengosongkan pemperibadian akan menetapkan semula item disimpan, sejarah dan cop peneroka sambil mengekalkan kelayakan jejak permintaan anda.",
    noSavedMerchants: "Tekan ikon hati pada mana-mana kedai untuk menyimpannya di sini.",
    noSavedProducts: "Tekan ikon hati pada mana-mana produk untuk menyimpannya.",
    noRecentlyViewed: "Kedai dan produk yang anda layari akan dipaparkan di sini secara automatik.",
    unavailableBadge: "Tidak tersedia",
    removedListingNote: "Tidak lagi tersenarai dalam katalog langsung semasa.",
    soldOutNote: "Tidak tersedia buat masa ini di cawangan ini.",
    otherTownBadge: (townName) => `Di ${townName}`,
    switchToViewCta: "Tukar bandar",
    removeCta: "Buang",
    catalogUnavailableNote: "Katalog langsung tidak tersedia buat masa ini — item disimpan akan disemak semula apabila tersedia.",
    localExplorerTitle: "Peneroka Lokal",
    townPassportTitle: "Pasport Bandar",
    townPassportEmpty: "Lawati kedai langsung atau lihat produk lokal untuk mengumpul cop bandar pertama anda.",
    townPassportStats: (outlets, items) => `${outlets} kedai · ${items} item`,
    outletsVisitedLabel: "Kedai Dilawati",
    itemsExploredLabel: "Item Diterokai",
    savedCountLabel: "Disimpan",
    milestonesTitle: "Pencapaian Penerokaan",
    viewMilestonesCta: (unlocked, total) => `Pencapaian (${unlocked}/${total})`,
    hideMilestonesCta: "Sembunyi",
    clearPersonalizationConfirmTitle: "Set semula pemperibadian pada peranti ini?",
    clearPersonalizationConfirmBody:
      "Ini akan mengosongkan kedai & produk disimpan, sejarah baru dilihat dan cop Pasport Bandar. Pautan jejak permintaan anda kekal selamat.",
    clearPersonalizationConfirmCta: "Ya, kosongkan",
    clearPersonalizationCancelCta: "Batal",
    milestoneUnlockedToast: (title) => `Pencapaian dibuka: ${title}`,
    milestones: {
      first_spot: {
        title: "Kedai Lokal Pertama",
        description: "Melawati kedai kejiranan pertama anda di Hi!Town",
      },
      curious_taster: {
        title: "Peneroka Ingin Tahu",
        description: "Menerokai 3 item tempatan yang unik",
      },
      local_regular: {
        title: "Pelanggan Setia Lokal",
        description: "Melawati 3 kedai kejiranan yang unik",
      },
      neighborhood_pro: {
        title: "Juara Kejiranan",
        description: "Melawati 5 kedai kejiranan yang unik",
      },
      town_hopper: {
        title: "Pengembara Bandar",
        description: "Mengumpul cop Pasport Bandar di 2 atau lebih bandar",
      },
      favourite_curator: {
        title: "Pengumpul Kegemaran",
        description: "Menyimpan 3 atau lebih kedai atau produk lokal",
      },
    },
  },
  account: {
    cardTitle: "Akaun & Segerak Awan",
    guestBadge: "Tetamu",
    signedInBadge: "Log Masuk",
    guestSubtitle: "Layari bebas, simpan kegemaran lokal dan hantar pertanyaan. Log masuk untuk segerak merentas peranti serta buka XP Peneroka & Pasport Bandar.",
    signedInSubtitle: (email) => `Disegerak automatik sebagai ${email}`,
    syncSaved: "Disimpan",
    syncSaving: "Menyimpan…",
    syncOffline: (pending) => (pending > 0 ? `Luar talian · ${pending} tertunda` : "Luar talian"),
    syncRetryRequired: "Perlu cuba semula",
    syncRetryCta: "Cuba segerak semula",
    guestLocalPill: "Peranti ini",
    openAuthCta: "Log masuk / Daftar akaun",
    closeAuthCta: "Tutup",
    tabSignIn: "Log Masuk",
    tabSignUp: "Daftar Akaun",
    tabMagicLink: "Pautan Ajaib",
    emailLabel: "Alamat e-mel",
    emailPlaceholder: "anda@contoh.com",
    passwordLabel: "Kata laluan",
    passwordPlaceholder: "Sekurang-kurangnya 8 aksara",
    displayNameLabel: "Nama paparan",
    displayNamePlaceholder: "cth. Aisyah / Amir",
    signInCta: "Log Masuk dengan E-mel",
    signUpCta: "Cipta Akaun Percuma",
    magicLinkCta: "Hantar Pautan Log Masuk",
    forgotPasswordCta: "Lupa kata laluan?",
    resetPasswordSent: "E-mel tetapan semula kata laluan dihantar. Semak peti masuk anda.",
    magicLinkSent: "Pautan log masuk dihantar! Semak e-mel anda pada peranti ini.",
    signUpConfirmSent: "E-mel pengesahan dihantar! Sahkan pautan e-mel untuk melengkapkan log masuk.",
    signedInToast: "Berjaya log masuk — akaun Hi!Town anda disegerak secara automatik",
    signedOutToast: "Telah log keluar — anda boleh terus melayari sebagai tetamu",
    profileSavedToast: "Profil & pilihan disimpan",
    authConfirmedNotice: "Pautan e-mel disahkan — sesi anda kini aktif.",
    recoveryPromptTitle: "Tetapkan kata laluan baharu",
    newPasswordLabel: "Kata laluan baharu",
    updatePasswordCta: "Kemas Kini Kata Laluan",
    passwordUpdatedToast: "Kata laluan berjaya dikemas kini",
    profileSectionTitle: "Profil Pelanggan",
    saveProfileCta: "Simpan profil",
    savingProfileCta: "Menyimpan…",
    editProfileCta: "Sunting profil",
    cancelEditCta: "Batal",
    profileSaveFailedError: "Tidak dapat menyimpan nama paparan sekarang. Draf anda dikekalkan — sila cuba lagi.",
    profileSaveOfflineError: "Anda di luar talian. Sambung semula internet untuk menyimpan nama paparan.",
    displayNameEmptyError: "Sila masukkan nama paparan sebelum menyimpan.",
    magicLinkSendingCta: "Menghantar pautan ajaib…",
    magicLinkHintInvalidEmail: "Masukkan alamat e-mel yang sah untuk mengaktifkan butang pautan ajaib.",
    magicLinkHintCaptchaPending: "Lengkapkan pengesahan keselamatan di atas untuk menghantar pautan.",
    magicLinkHintCaptchaExpired: "Pengesahan keselamatan tamat tempoh — tekan Cuba lagi di atas.",
    magicLinkHintCaptchaError: "Pengesahan keselamatan gagal dimuatkan — tekan Cuba lagi di atas.",
    signOutCta: "Log keluar",
    switchAccountHint: "Untuk menukar akaun, log keluar dahulu — log masuk seterusnya dimuatkan dengan bersih tanpa mencampur item disimpan.",
    notifPrefsTitle: "Pilihan Notifikasi",
    notifPrefsSubtitle: "Pilih kemas kini yang anda inginkan apabila notifikasi dilancarkan (disimpan automatik ke akaun; Web Push belum aktif).",
    notifInquiryUpdates: "Kemas kini status permintaan",
    notifLocalDeals: "Tawaran & sorotan bandar lokal",
    notifTownLaunches: "Pelancaran bandar baharu Malaysia",
    notifPushInactiveNote: "Pilihan disimpan sahaja — notifikasi tolak pelayar belum diaktifkan lagi.",
    deleteAccountCta: "Padam Akaun & Data Awan",
    deleteAccountConfirmTitle: "Padam akaun Hi!Town anda secara kekal?",
    deleteAccountConfirmBody: "Ini memadam akaun, item disimpan, troli, Pasport Bandar dan profil anda daripada awan secara kekal. Rekod pertanyaan peniaga sedia ada kekal tidak terjejas.",
    deleteAccountConfirmCta: "Ya, padam akaun",
    deleteAccountDoneToast: "Akaun & data awan telah dipadam.",
    levelLabel: (level) => `Tahap ${level}`,
    xpLabel: (xp) => `${xp} XP`,
    levelNames: {
      1: "Pendatang Baharu Kejiranan",
      2: "Peneroka Lokal",
      3: "Orang Dalam Bandar",
      4: "Pemandu Komuniti",
      5: "Perintis Malaysia",
      6: "Legenda Hi!Town",
    },
    guestPreviewBadge: "Pratonton Peneroka",
    guestPreviewTitle: "Buka XP Peneroka, Pencapaian & Pasport Bandar",
    guestPreviewBody: "Daftar akaun percuma Hi!Town untuk mengumpul XP disahkan, cop Pasport Bandar di seluruh Malaysia dan segerak kegemaran secara automatik.",
    guestPreviewCta: "Daftar / Log masuk untuk buka",
    guestPreviewMilestonesHint: "Pratonton pencapaian di bawah — log masuk untuk mula mengumpul kemajuan disahkan.",
    errorInvalidEmail: "Sila masukkan alamat e-mel yang sah.",
    errorShortPassword: "Sila guna kata laluan sekurang-kurangnya 8 aksara.",
    errorCaptchaRequired: "Sila lengkapkan pengesahan keselamatan ringkas dahulu.",
    errorCaptchaExpired: "Pengesahan keselamatan telah tamat tempoh. Sila cuba lagi.",
    errorCaptchaFailed: "Pengesahan keselamatan gagal dimuatkan. Semak sambungan anda dan cuba lagi.",
    retryCaptchaCta: "Cuba lagi",
    errorGeneric: "Tidak dapat melengkapkan permintaan sekarang. Sila cuba lagi.",
    lastSyncedLabel: (time) => `Terakhir disimpan ${time}`,
  },
  gamification: {
    missionsTitle: "Misi Penemuan",
    missionsSubtitle: "Terokai kedai & produk tempatan sebenar dalam talian untuk meraih XP Peneroka.",
    missionsCompletedCount: (done, total) => `${done}/${total} selesai`,
    missionCompletedBadge: "Selesai",
    missionInProgressBadge: "Aktif",
    missionActionCta: "Teroka",
    missionCompletedToast: (title, xp) => `Misi selesai: ${title} (+${xp} XP)`,
    xpGainLabel: (xp) => `+${xp} XP`,
    nextLevelLabel: (level, title) => `Seterusnya: Tahap ${level} · ${title}`,
    xpToNextLabel: (xp) => `${xp} XP lagi ke tahap seterusnya`,
    maxLevelBadge: "Tahap Peneroka Tertinggi",
    earnedAchievementsTitle: "Pencapaian Diperoleh",
    upcomingAchievementsTitle: "Pencapaian Akan Datang",
    noEarnedAchievementsYet: "Layari kedai dan produk tempatan selepas log masuk untuk membuka pencapaian pertama.",
    allAchievementsUnlocked: "Semua pencapaian aktif telah dibuka!",
    viewAllMissionsCta: "Lihat misi & pasport",
    noEligibleMissionsNote: "Misi baharu akan tersedia secara automatik apabila lebih banyak kedai diterbitkan di bandar ini.",
    nonFinancialFootnote: "XP & lencana Peneroka meraikan penemuan lokal dan tidak mempunyai nilai kewangan.",
  },
  aiDiscovery: {
    badge: "Hi!Town AI",
    title: "Tanya Hi!Town AI",
    subtitle: (townName) =>
      `Beritahu selera atau bajet anda di ${townName} — disokong katalog sebenar Hi!Town.`,
    exploreToggleOpen: "Tanya Hi!Town AI",
    exploreToggleClose: "Tutup AI",
    inputPlaceholder: "cth. Sarapan bawah RM15, atau kedai kopi yang masih buka...",
    sendCta: "Tanya",
    cancelCta: "Batal",
    loadingText: "Menyemak kedai & menu sebenar Hi!Town...",
    newChatCta: "Sembang baharu",
    budgetLabel: "Bajet:",
    budgetAny: "Semua",
    budgetUnderRm: (rm) => `≤ RM${rm}`,
    suggestedTitle: "Cuba tanya",
    suggestedPrompts: [
      "Cari sarapan bawah RM15",
      "Ada kedai kopi yang masih buka?",
      "Cadangkan makanan untuk 4 orang dengan RM50",
      "Cadangkan sesuatu yang berbeza daripada kegemaran biasa saya",
    ],
    merchantsHeading: "Kedai dicadangkan",
    productsHeading: "Menu dicadangkan",
    viewShopCta: "Lihat kedai",
    viewItemCta: "Lihat menu",
    estimatedBudgetBadge: "Anggaran Bajet",
    estimatedTotalLabel: (totalFormatted, budgetRm) =>
      `Anggaran ${totalFormatted} dalam bajet RM${budgetRm}`,
    followUpTitle: "Soalan susulan",
    groundedFootnote:
      "Cadangan berasaskan data katalog Hi!Town yang disahkan. Ketersediaan & caj penghantaran disahkan oleh peniaga.",
    errorUnavailableTitle: "Hi!Town AI tidak tersedia buat sementara waktu",
    errorUnavailableBody:
      "Anda boleh cuba sebentar lagi atau teroka semua kedai dan menu tempatan di halaman Teroka.",
    retryCta: "Cuba lagi",
    browseExploreCta: "Buka Teroka",
    cancelledNotice: "Permintaan dibatalkan.",
    signInRequiredTitle: "Log masuk untuk guna Hi!Town AI",
    signInRequiredBody:
      "Daftar atau log masuk ke akaun Hi!Town percuma untuk bertanya kepada AI tentang kedai dan makanan tempatan. Tetamu masih boleh meneroka semua kedai secara percuma.",
    signInCta: "Log masuk / Daftar akaun",
    disabledTitle: "Hi!Town AI belum diaktifkan",
    disabledBody:
      "Carian AI sedang dimatikan buat sementara waktu. Semua kedai, menu, dan carian biasa di halaman Teroka berfungsi seperti biasa.",
    quotaReachedTitle: "Had harian Hi!Town AI telah dicapai",
    concurrencyBusyTitle: "Satu carian AI pada satu masa",
    voice: {
      speakCta: "Cakap",
      stopListeningCta: "Berhenti",
      cancelListeningCta: "Batal",
      listeningLabel: (langLabel) => `Mendengar (${langLabel})…`,
      listeningHint: "Cakap dengan jelas dalam satu ayat ringkas, kemudian tekan Berhenti.",
      reviewBeforeSendHint: "Semak atau sunting soalan anda di atas, kemudian tekan Tanya untuk hantar.",
      spokenLanguageLabel: "Bahasa suara:",
      languageNames: {
        en: "English",
        bm: "Bahasa Melayu",
        zh: "中文",
      },
      disclosureTitle: "Sebelum menggunakan input suara",
      disclosureBody:
        "Hi!Town mengukur aras mikrofon pada peranti ini. Pelayar mungkin menghantar pertuturan ke perkhidmatan pengecamannya. Hi!Town tidak merakam, menyimpan atau memuat naik audio. Hanya teks yang anda semak dan hantar diterima oleh Hi!Town AI.",
      disclosureContinueCta: "Teruskan & cakap",
      disclosureTypeInsteadCta: "Taip sahaja",
      privacyFootnote:
        "Aras bunyi kekal pada peranti ini. Pelayar mungkin menggunakan perkhidmatan pertuturan dalam talian. Hi!Town AI hanya menerima teks yang anda hantar.",
      unsupportedNotice:
        "Input suara tidak disokong oleh pelayar ini. Anda boleh menaip soalan seperti biasa bila-bila masa.",
      errorPermissionDenied:
        "Kebenaran mikrofon tidak diberikan. Anda boleh aktifkan akses mikrofon dalam tetapan pelayar atau taip soalan anda.",
      errorNoMicrophone:
        "Tiada mikrofon dikesan pada peranti ini. Sila semak tetapan peranti atau taip soalan anda.",
      errorNoSpeech:
        "Tiada suara dikesan. Cuba cakap sedikit lebih dekat dengan mikrofon, atau taip soalan anda.",
      errorTimeout:
        "Masa mendengar telah tamat. Tekan Cakap untuk cuba lagi atau taip soalan anda.",
      errorNetwork:
        "Pengecaman suara tidak dapat disambungkan sekarang. Semak sambungan internet dan cuba lagi, atau taip soalan anda.",
      errorLanguageNotSupported:
        "Perkhidmatan suara pelayar anda tidak menyokong bahasa pertuturan ini. Cuba tukar bahasa suara atau taip sahaja.",
      errorInterrupted:
        "Input suara telah terganggu. Tekan Cakap untuk cuba lagi atau taip soalan anda.",
      errorGeneric:
        "Tidak dapat merakam pertuturan sekarang. Sila cuba lagi atau taip soalan anda seperti biasa.",
      cancelledNotice: "Input suara dibatalkan. Tiada kuota AI digunakan.",
      listenCta: "Dengar",
      stopSpeakingCta: "Berhenti",
      replayCta: "Ulang",
      speakingStatus: "Membaca jawapan dengan kuat…",
      playbackUnavailableNotice: "Main balik suara tidak disokong dalam pelayar ini.",
      playbackNoMatchingVoiceNotice: (langLabel) =>
        `Tiada suara ${langLabel} tersedia pada peranti ini. Anda boleh membaca jawapan di atas.`,
      playbackErrorNotice: "Tidak dapat memainkan jawapan suara buat masa ini.",
    },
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
    EVENT_NOT_FOUND: "Acara komuniti ini tidak tersedia atau telah ditarik balik.",
    VALIDATION_ERROR: "Sila semak maklumat hubungan dan item pilihan anda, kemudian cuba lagi.",
    INTERNAL_ERROR: "Ralat teknikal berlaku di pihak kami. Sila cuba sebentar lagi.",
  },
  events: {
    happeningInTownTitle: "Sedang Berlaku di Bandar",
    happeningInTownSubtitle: (townName) => `Aktiviti komuniti & acara awam yang disemak di ${townName}`,
    seeAllEvents: "Lihat semua acara",
    directoryTitle: "Acara Komuniti",
    directorySubtitle: (townName) => `Aktiviti awam akan datang di ${townName}`,
    policyExplanation:
      "Temui aktiviti komuniti tulen, pasar tempatan, festival, bengkel dan acara awam yang disemak oleh Hi!Town.",
    communityPolicyLink: "Polisi Acara Komuniti",
    submissionTermsLink: "Terma Penghantaran Acara",
    organizerPromptTitle: "Menganjurkan acara komuniti? Hantar acara anda untuk semakan.",
    organizerPromptBody:
      "Terbuka kepada penganjur yang disahkan bagi aktiviti komuniti awam yang tulen (bukan majlis peribadi atau promosi satu kedai). Semua penyenaraian memerlukan semakan dan kelulusan Operator di Niaga AI.",
    organizerSubmitCta: "Hantar melalui Niaga AI",
    organizerRegisterCta: "Daftar di Niaga AI",
    organizerGuideNote:
      "Penganjur sedia ada: hantar melalui papan pemuka Niaga AI Admin anda (Hi!Town Marketplace → Hi!Town Events).",
    organizerNewNote:
      "Penganjur baharu: daftar melalui aliran pendaftaran Niaga AI terlebih dahulu untuk menghantar acara.",
    searchPlaceholder: "Cari pasar, bengkel, festival, lokasi...",
    dateFromLabel: "Dari",
    dateToLabel: "Hingga",
    clearFilters: "Set semula penapis",
    loadMore: "Muat lagi acara",
    loadingMore: "Memuatkan...",
    initialLoading: "Menyemak acara komuniti akan datang...",
    emptyTitle: (townName) => `Tiada acara komuniti akan datang di ${townName} buat masa ini`,
    emptyBody:
      "Semak semula tidak lama lagi untuk pasar tempatan, bengkel, festival dan aktiviti kejiranan yang disemak.",
    emptyFilteredTitle: "Tiada acara sepadan ditemui",
    emptyFilteredBody: "Cuba kosongkan penapis, ubah julat tarikh atau cari kata kunci lain.",
    errorTitle: "Acara komuniti tidak tersedia buat sementara waktu",
    errorBody: "Kami tidak dapat memuatkan senarai acara terkini sekarang. Sila cuba sebentar lagi.",
    networkErrorTitle: "Sambungan terganggu",
    networkErrorBody: "Semak sambungan internet anda dan tekan cuba lagi.",
    cursorExpiredBody: "Senarai acara telah dikemas kini. Tekan cuba lagi untuk halaman terkini.",
    retryCta: "Cuba lagi",
    disabledTitle: "Acara Komuniti belum diaktifkan",
    disabledBody:
      "Hi!Town sedang menyediakan penemuan acara komuniti yang disemak. Terokai kedai dan makanan tempatan di bandar anda buat masa ini.",
    backToHome: "Kembali ke Utama",
    backToEvents: "Semua Acara",
    unavailableTitle: "Acara tidak tersedia",
    unavailableBody:
      "Acara komuniti ini mungkin telah tamat, dibatalkan, ditarik balik atau tidak lagi tersedia di bandar ini.",
    devPreviewBadge: "Pratonton Pembangunan",
    multiDayBadge: "Pelbagai hari",
    statusScheduled: "Akan Datang",
    statusOngoing: "Sedang Berlangsung",
    statusEnded: "Tamat",
    feeLabel: "Yuran Penyertaan",
    feeFree: "Percuma",
    feeNotSpecified: "Yuran tidak dinyatakan",
    dateAndTimeLabel: "Tarikh & Masa (Malaysia)",
    venueLabel: "Lokasi",
    organizerLabel: "Dianjurkan oleh",
    descriptionLabel: "Mengenai acara ini",
    accessibilityLabel: "Kebolehcapaian",
    nearbyFacilitiesLabel: "Kemudahan Berdekatan",
    contactOrganizerLabel: "Hubungi Penganjur",
    contactNotProvided: "Tiada nombor telefon atau WhatsApp awam disenaraikan oleh penganjur.",
    callOrganizer: "Hubungi",
    whatsappOrganizer: "WhatsApp",
    getDirections: "Arah Lokasi",
    shareEvent: "Kongsi",
    linkCopied: "Pautan disalin",
    directArrangementNote:
      "Penyenaraian maklumat komuniti sahaja. Kehadiran, pertanyaan dan sebarang yuran diuruskan terus bersama penganjur. Hi!Town tidak menjual tiket, mengutip bayaran atau menjamin tempat duduk.",
    reportEventLink: "Laporkan acara ini",
    allCategories: "Semua jenis",
    categories: {
      market: "Pasar",
      festival: "Festival",
      workshop: "Bengkel",
      community: "Komuniti",
      other: "Lain-lain",
    },
    timeframes: {
      all: "Semua akan datang",
      now: "Sedang Berlangsung",
      today: "Hari Ini",
      tomorrow: "Esok",
      weekend: "Hujung Minggu Ini",
      week: "7 Hari Seterusnya",
    },
    rankingTiers: {
      happening_now: "Sedang Berlangsung",
      today: "Hari Ini",
      tomorrow: "Esok",
      this_weekend: "Hujung Minggu Ini",
      coming_up_7d: "Akan Datang",
      upcoming: "Seterusnya",
      ended: "Tamat",
    },
  },
  location: {
    findNearby: "Cari berhampiran",
    nearbyActive: "Berhampiran aktif",
    useMyLocation: "Guna lokasi saya",
    refreshLocation: "Kemas kini lokasi",
    clearLocation: "Kosongkan lokasi",
    locating: "Menyemak lokasi…",
    tryAgain: "Cuba lagi",
    browseManually: "Layari secara manual",
    discoverMode: "Teroka",
    nearbyMode: "Berhampiran",
    nearbyModeTitle: (townName) => `Berhampiran di ${townName}`,
    nearbyModePromptTitle: "Cari kedai lebih dekat dengan anda",
    nearbyModePromptBody: (townName) =>
      `Kongsi lokasi semasa anda untuk sesi ini bagi menyusun cawangan ${townName} mengikut anggaran jarak garis lurus.`,
    sessionPrivacyNote:
      "Digunakan hanya dalam sesi pelayar ini untuk mengira anggaran jarak. Tidak disimpan atau dikongsi.",
    approximateNote: "Anggaran jarak garis lurus",
    distanceFilterLabel: "Jarak",
    withinKm: (km) => `Dalam ${km} km`,
    anyDistance: "Sebarang jarak",
    lowAccuracyNote: (accuracyMeters) =>
      `Ketepatan lokasi adalah anggaran (~${Math.round(accuracyMeters)} m). Jarak mungkin berbeza sedikit.`,
    staleLocationNote:
      "Bacaan lokasi anda melebihi 10 minit. Tekan Kemas kini lokasi untuk jarak terkini.",
    unknownLocationSectionTitle: "Cawangan tanpa koordinat peta diterbitkan",
    unknownLocationSectionNote:
      "Cawangan ini masih aktif di bandar ini, tetapi pin peta tepat belum diterbitkan lagi.",
    unknownLocationBadge: "Jarak tidak tersedia",
    noOutletsWithinRadius: (km, townName) =>
      `Tiada cawangan dengan koordinat diterbitkan ditemui dalam lingkungan ${km} km di ${townName}.`,
    showAnyDistance: "Papar sebarang jarak",
    errorDenied:
      "Kebenaran lokasi tidak diberikan. Anda masih boleh melayari secara manual atau aktifkan akses lokasi dalam tetapan pelayar.",
    errorUnavailable:
      "Kami tidak dapat mengesan lokasi sekarang. Cuba bergerak ke ruang terbuka atau layari kedai secara manual.",
    errorTimeout:
      "Semakan lokasi mengambil masa terlalu lama. Tekan Cuba lagi atau teruskan melayari secara manual.",
    errorUnsupported:
      "Perkhidmatan lokasi tidak disokong dalam pelayar ini. Anda masih boleh melayari semua kedai mengikut bandar.",
    errorOffline:
      "Anda kelihatan di luar talian. Sambung semula internet atau cuba lagi apabila isyarat stabil.",
    areYouNearTown: (townName, distanceKm) =>
      `Adakah anda berhampiran ${townName}? (~${Math.max(1, Math.round(distanceKm))} km)`,
    switchTownCta: (townName) => `Tukar ke ${townName}`,
    stayHereCta: "Kekal di sini",
    suggestedTownComingSoonNote: (townName) =>
      `${townName} disenaraikan sebagai Akan Datang — kedai langsung belum dibuka di sana lagi.`,
    suggestedTownSuspendedNote: (townName) =>
      `${townName} dijeda sementara untuk paparan langsung buat masa ini.`,
    locationSectionTitle: "Lokasi & Arah",
    addressUnavailable: "Alamat jalan awam belum disediakan untuk cawangan ini.",
    getDirections: "Dapatkan Arah",
    directionsUnavailable: "Arah tidak tersedia sehingga alamat awam atau pin peta diterbitkan.",
    verificationUnverified: "Belum disahkan",
    verificationMerchantDeclared: "Diisytihar peniaga",
    verificationIndependentlyVerified: "Disahkan secara bebas",
    addressVerifiedCoordsMissingNote:
      "Alamat awam telah direkodkan, tetapi koordinat pin peta tepat belum diterbitkan.",
    recordedOn: (date) => `Dikemas kini ${date}`,
    accessibilitySectionTitle: "Kebolehcapaian",
    accessibilityDisclaimer:
      "Dipaparkan berdasarkan pengisytiharan peniaga atau semakan bebas apabila tersedia. Maklumat boleh berubah — sila sahkan keperluan khusus terus dengan cawangan.",
    accessibilityYes: "Ya",
    accessibilityNo: "Tidak",
    accessibilityUnknown: "Maklumat tidak disediakan",
    accessibilityNoneDisclosed:
      "Maklumat kebolehcapaian belum disediakan untuk cawangan ini.",
    accessibilityUndisclosedToggle: (count) => `${count} perkara tanpa maklumat disediakan`,
    accessibilityLabels: {
      wheelchair_accessible_entrance: "Laluan masuk mesra kerusi roda",
      wheelchair_accessible_seating: "Tempat duduk mesra kerusi roda",
      accessible_toilet: "Tandas mesra OKU",
      step_free_access: "Akses tanpa tangga",
      oku_parking: "Parkir OKU",
      family_friendly_facilities: "Kemudahan mesra keluarga",
      baby_changing_facilities: "Kemudahan tukar lampin bayi",
    },
    facilitiesSectionTitle: "Kemudahan Berdekatan",
    facilitiesNoneDisclosed:
      "Maklumat kemudahan di premis atau berdekatan belum disediakan untuk cawangan ini.",
    facilitiesDisclaimer:
      "Butiran kemudahan adalah daripada pengisytiharan peniaga atau semakan bebas dan boleh berubah. Maklumat surau tidak menandakan pensijilan halal atau pemilikan perniagaan.",
    onsiteBadge: "Di premis",
    nearbyBadge: "Berdekatan",
    distanceFromOutlet: (compactDist) => `${compactDist} dari cawangan`,
    facilityDirectionsCta: "Arah",
    facilityDirectionsUnavailable: "Pin peta belum disediakan",
    facilityTypes: {
      onsite_surau: "Surau di premis",
      nearby_surau: "Surau berdekatan",
      public_parking: "Parkir awam",
      accessible_parking: "Parkir OKU",
      nearby_public_toilets: "Tandas awam berdekatan",
    },
    filtersToggleLabel: "Kemudahan & kebolehcapaian",
    clearFacilityFilters: "Kosongkan penapis kemudahan",
    noFacilityMatchesTitle: "Tiada cawangan sepadan dengan penapis kemudahan ini",
    noFacilityMatchesBody:
      "Hanya cawangan dengan maklumat yang diisytiharkan secara jelas dipaparkan. Cuba kosongkan satu atau lebih penapis untuk melihat semua kedai di bandar ini.",
    filterChips: {
      surau: "Surau (di premis / berdekatan)",
      parking: "Maklumat parkir",
      nearby_public_toilets: "Tandas awam berdekatan",
      wheelchair_accessible_entrance: "Laluan kerusi roda",
      step_free_access: "Akses tanpa tangga",
      accessible_toilet: "Tandas OKU",
      oku_parking: "Parkir OKU",
      family_friendly_facilities: "Mesra keluarga",
      baby_changing_facilities: "Tukar lampin bayi",
      wheelchair_accessible_seating: "Tempat duduk kerusi roda",
    },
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
    selectTownSubtitle: "浏览马来西亚全部 13 个州属与 3 个联邦直辖区的小镇。",
    items: "件商品",
    item: "件商品",
    estimatedSubtotal: "预估小计",
    merchantQuotedFee: "由店家报价",
    clear: "清空",
    imageUnavailable: "暂无图片",
    loadingPhoto: "正在加载图片…",
  },
  home: {
    greetingPrefix: "Hi!",
    searchPlaceholder: "想喝咖啡、烤多士，还是新鲜出炉的面包？",
    categoriesTitle: "探索你的城镇",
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
    subtitle: "本地人推荐的晨间组合与社区好物",
    townPicksBadge: "小镇推荐",
    featuredPicksTitle: "今日邻里精选",
    neighborhoodHighlights: "本地街坊力荐",
    addToRequest: "加入咨询单",
    noDealsYetTitle: (townName) => `${townName} 暂未发布特别优惠`,
    noDealsYetBody: (townName, shopCount) =>
      `${townName} 当前有 ${shopCount} 家本地好店正在营业，快去「发现」浏览完整实时菜单吧！`,
    browseLiveMenuCta: "浏览实时菜单",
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
  merchant: {
    ctaLabel: "成为商家",
    meCardBadge: "Hi!Town 0% 平台抽成",
    meCardTitle: "在本地经营一家小店？",
    meCardDesc: "将您的 Niaga AI 商品目录同步到 Hi!Town，让附近街坊轻松发现您的门店并直接发送咨询单。",
    meCardCta: "成为商家",
    homeBannerBadge: "本地商家招募",
    homeBannerTitle: "让更多邻里在 Hi!Town 发现您的好店",
    homeBannerDesc: "Hi!Town 平台 0% 交易抽成。继续在 Niaga AI 管理菜单，并与顾客直接沟通付款及自取或配送。",
    homeBannerCta: "成为商家",
    emptyTownPrompt: (townName) =>
      `您在${townName}经营门店吗？欢迎成为首批入驻 Hi!Town 的本地商家。`,
    emptyTownComingSoonPrompt: (townName) =>
      `您在${townName}开店吗？欢迎先通过 Niaga AI 提前登记，待本镇开放后即可上线。`,
    emptyTownCta: "成为商家",
    pageBadge: "Hi!Town 本地商家入驻",
    heroTitle: "您的小镇，您的顾客，您的生意。",
    heroSubtitle: "加入 Hi!Town，把您的产品介绍给本地社区的顾客。",
    heroPrimaryCta: "加入 Hi!Town",
    heroSecondaryCta: "已有 Niaga AI 账号？立即启用您的门店列表。",
    townSectionTitle: "选择门店所在小镇",
    townLiveNotice: (townName) =>
      `${townName}为当前已开放的首发小镇。符合条件并在 Niaga AI 发布 Hi!Town 销售渠道的门店可直接在此展示。`,
    townComingSoonNotice: (townName) =>
      `${townName}目前尚未对外正式开放浏览。当地商家仍可先通过 Niaga AI 提前注册，待该小镇开放且门店符合发布条件后即可上线。`,
    townPickerHint: "下方 Niaga AI 注册链接会自动带上您当前所选的小镇参数。",
    benefitsTitle: "为什么本地商家选择 Hi!Town",
    benefitsSubtitle: "简单直接的本地曝光，无需重复维护商品系统",
    benefits: [
      {
        id: "zero-commission",
        title: "Hi!Town 0% 交易抽成",
        description: "顾客通过 Hi!Town 发送咨询单，Hi!Town 平台不收取任何交易佣金。",
      },
      {
        id: "local-discovery",
        title: "本地门店与好物发现",
        description: "让同镇街坊在手机上轻松浏览您的招牌美食、烘焙、生鲜或日用好物。",
      },
      {
        id: "single-catalog",
        title: "继续在 Niaga AI 管理菜单",
        description: "商品、价格、规格与库存状态统一在 Niaga AI 更新，告别重复录单与多系统维护。",
      },
      {
        id: "cashier-inquiries",
        title: "咨询单直达 Niaga AI Cashier",
        description: "来自 Hi!Town 的顾客咨询会直接进入 Niaga AI Cashier，方便门店团队及时跟进。",
      },
      {
        id: "direct-arrangement",
        title: "付款与配送由买卖双方直接约定",
        description: "由您与顾客直接确认最终细节、收款方式及到店自取或店家配送安排。",
      },
    ],
    termsNoteTitle: "透明说明",
    termsNoteBody:
      "Hi!Town 不收取平台交易抽成；相关 Niaga AI 订阅条款以及门店审核与发布资格规则仍适用。Hi!Town 不对销量作保证，亦不提供免费 Niaga AI 订阅承诺。",
    pathsTitle: "两种加入方式",
    pathsSubtitle: "根据您目前的门店情况选择对应路径",
    newMerchantBadge: "首次使用 Niaga AI",
    newMerchantTitle: "注册我的商家账号",
    newMerchantDesc:
      "还没有 Niaga AI 商家账号？先在 Niaga AI 创建您的门店工作区，随后即可配置商品目录并开启 Hi!Town 销售渠道。",
    newMerchantCta: "注册我的商家账号",
    newMerchantExternalHint: (townName) => `将在新标签页打开 niagaai.my（${townName}）`,
    newMerchantConfirmNote: "商家注册流程、账号开通及小镇参数处理均由 Niaga AI 最终确认。",
    existingMerchantBadge: "现有 Niaga AI 商家",
    existingMerchantTitle: "已有 Niaga AI 账号？直接启用 Hi!Town",
    existingMerchantDesc: "无需重新注册，直接在您现有的 Niaga AI 商家工作区中开启 Hi!Town：",
    existingMerchantSteps: [
      "登录您现有的 Niaga AI 工作区。",
      "打开 Admin → Selling Methods → 配置 Hi!Town。",
      "选择您的门店与商品。",
      "核对并确认对外公开的联系方式。",
      "发布该门店。",
      "准备好后开启顾客咨询功能。",
    ],
    existingMerchantSecurityNote:
      "为保障您的账号安全，请勿在 Hi!Town 内输入 Niaga AI 登录密码。所有商家登录、商品编辑与发布操作均在 Niaga AI 内完成。",
    publicListingLabel: "公开门店页面链接格式",
    publicListingHint: "门店在 Niaga AI 发布后，本地顾客可直接访问并分享您的门店专属链接：",
    howItWorksTitle: "入驻流程",
    howItWorksSubtitle: "简单 3 步，开始接收本地顾客咨询",
    howItWorksSteps: [
      {
        title: "在 Niaga AI 注册或连接现有门店",
        description: "在 Niaga AI 注册新商家账号，或在现有商家工作区中启用 Hi!Town 渠道。",
      },
      {
        title: "整理并发布商品目录",
        description: "直接从 Niaga AI 商品库勾选门店、菜单项目、营业时间及公开联系方式。",
      },
      {
        title: "接收本地顾客咨询单",
        description: "顾客咨询将发送至 Niaga AI Cashier，由您直接与顾客确认订单、收款以及自取或配送方式。",
      },
    ],
    faqTitle: "常见问题",
    faqSubtitle: "加入前先了解清楚",
    faqs: [
      {
        question: "Hi!Town 会收取交易抽成吗？",
        answer:
          "不会。Hi!Town 对平台上的顾客咨询收取 0% 交易抽成；不过 Niaga AI 订阅条款以及门店资格与发布规则仍适用。",
      },
      {
        question: "入驻 Hi!Town 需要 Niaga AI 账号吗？",
        answer:
          "需要。Niaga AI 是商家账号、门店资料、商品目录、价格、上架状态与 Cashier 咨询处理的唯一数据源，避免您在两套系统重复管理商品。",
      },
      {
        question: "我已经在用 Niaga AI 了，怎么加入 Hi!Town？",
        answer:
          "登录您现有的 Niaga AI 商家工作区，进入 Admin → Selling Methods，配置 Hi!Town 销售渠道，选择门店与商品，确认公开联系方式并在符合条件后发布门店即可。",
      },
      {
        question: "顾客的咨询单会发送到哪里？",
        answer:
          "顾客在 Hi!Town 提交的咨询单会直接同步至 Niaga AI Cashier，您的团队可在收银端查看并直接联系顾客。",
      },
      {
        question: "收款和配送如何安排？",
        answer:
          "收款以及到店自取或店家配送均由商家与顾客直接协商处理。Hi!Town 不托管货款，也不强制绑定第三方外送平台。",
      },
      {
        question: "目前支持哪些小镇？",
        answer:
          "Hi!Town 首发开放柔佛峇株巴辖（Batu Pahat）。永平（Yong Peng）、居銮（Kluang）、麻坡（Muar）等周边柔佛小镇的商家也欢迎提前通过 Niaga AI 注册，待当地正式开放且门店符合发布条件后即可上线展示。",
      },
    ],
    bottomCtaTitle: "准备好迎接更多同镇顾客了吗？",
    bottomCtaSubtitle: "立即前往 Niaga AI 注册商家，或在现有工作区的 Selling Methods 中启用 Hi!Town。",
    bottomBackHome: "返回 Hi!Town 首页",
  },
  states: {
    initialLoading: "正在加载本地好店…",
    backgroundRefreshing: "正在刷新最新菜单…",
    networkErrorTitle: "暂时无法连接 Hi!Town",
    networkErrorBody: "请检查您的网络连接，然后点击重试以重新加载本地好店。",
    catalogUnavailableTitle: "商品目录暂时不可用",
    catalogUnavailableBody: "实时商家同步暂时繁忙，请稍候片刻再试。",
    retryCta: "重试",
    loadingOptions: "正在加载商品规格…",
    loadingInquiry: "正在加载咨询单进度…",
  },
  pwa: {
    meAppExperienceTitle: "应用体验",
    installTitle: "安装 Hi!Town",
    installCta: "安装 Hi!Town",
    installShortCta: "安装",
    installBannerTitle: "将 Hi!Town 添加到主屏幕",
    installBannerBody: "全屏应用模式一键打开，更快浏览峇株巴辖好店。",
    installedBadge: "已安装",
    installedDesc: "您正在以已安装的应用模式使用 Hi!Town。",
    meInstallDesc: "将 Hi!Town 添加到手机主屏幕，享受一键进入与更顺滑的移动逛店体验。",
    meInstallBrowserHint: "如需安装，请打开浏览器菜单并选择「安装应用」或「添加到主屏幕」。",
    dismissCta: "暂不",
    laterCta: "稍后",
    iosSheetTitle: "在 iOS 上安装 Hi!Town",
    iosSheetSubtitle: "只需简单 3 步，即可将 Hi!Town 添加到主屏幕：",
    iosStep1Title: "打开分享菜单",
    iosStep1Safari: "点击 Safari 底部或顶部的「分享」图标（带向上箭头的方框）。",
    iosStep1Chrome: "点击 Chrome 右上角地址栏中的「分享」图标。",
    iosStep1Other: "点击浏览器的「分享」菜单（若未看到「添加到主屏幕」，请改用 Safari 打开 Hi!Town）。",
    iosStep2Title: "选择「添加到主屏幕」",
    iosStep2Body: "在分享菜单中向下滑动，点击「添加到主屏幕（Add to Home Screen）」。",
    iosStep3Title: "确认添加",
    iosStep3Body: "点击右上角「添加（Add）」，即可在主屏幕上直接打开 Hi!Town。",
    iosGotItCta: "知道了",
    statusOnline: "在线",
    statusOffline: "离线",
    versionTitle: "应用版本与更新",
    checkUpdateCta: "检查更新",
    updateNowCta: "立即更新",
    updateReadyTitle: "Hi!Town 新版本已就绪",
    updateReadyBody: "安全刷新即可体验最新优化。",
    updateDeferredNote: "请先完成或保存当前咨询单，再刷新应用以完成更新。",
    upToDateNote: "您当前已是最新版本的 Hi!Town。",
    updateCheckUnavailable: "当前浏览器暂不支持手动检查更新。",
    notificationsTitle: "咨询单通知",
    notificationsComingSoonDesc:
      "咨询单状态推送通知将在后续版本推出。目前您可以随时在「咨询单」页面查看实时进度。",
    offlineBannerText: "当前处于离线状态 — 重新联网后将自动刷新实时菜单。",
    backOnlineText: "已重新联网 — 正在为您刷新最新小镇好店…",
    offlinePageTitle: "您当前处于离线状态",
    offlinePageBody: "重新连接网络后，即可继续浏览本地实时菜单并向街坊好店发送咨询单。",
    offlineFreshnessNote: "为确保商品价格与库存准确，离线状态下 Hi!Town 不会将过期菜单作为当前内容展示。",
    offlineRetryCta: "重试",
    offlineGoMeCta: "前往「我的」与应用设置",
  },
  nationwide: {
    activeBadge: "已开放",
    comingSoonBadge: "即将上线",
    suspendedBadge: "暂停开放",
    selectorSubtitle: "支持按小镇、州属或马来西亚 5 位邮编搜索全部 13 个州与 3 个联邦直辖区。",
    searchPlaceholder: "搜索小镇、州属或邮编（如 83000）...",
    recentTownsTitle: "最近浏览",
    statesTitle: "按州属与联邦直辖区浏览",
    federalTerritoriesTag: "联邦直辖区",
    useMyLocationCta: "使用我的位置",
    locatingCta: "正在定位…",
    locationUnsupported: "当前浏览器不支持定位服务。",
    locationDenied: "您已拒绝位置权限，可随时输入小镇名称或邮编搜索。",
    locationNotInMalaysia: "当前位置附近暂未匹配到马来西亚小镇。",
    locationSuggestedLabel: (townName, stateName, distanceKm) =>
      `附近推荐：${townName}，${stateName}（约 ${Math.max(1, Math.round(distanceKm))} 公里）`,
    useSuggestedCta: "选择此小镇",
    noTownMatchesTitle: "未找到匹配的小镇",
    noTownMatchesBody: "请尝试搜索其他小镇名称、州属名称或有效的马来西亚 5 位邮编。",
    postcodeMatchedLabel: (postcode) => `邮编 ${postcode}`,
    comingSoonTitle: (townName) => `${townName} 即将上线！`,
    comingSoonBody: (townName, stateName) =>
      `Hi!Town 尚未在 ${townName}（${stateName}）正式开放浏览。当地商家可通过 Niaga AI 提前登记，您也可以切换至已开放小镇逛逛。`,
    suspendedTitle: (townName) => `${townName} 暂时休整中`,
    suspendedBody: (townName, stateName) =>
      `${townName}（${stateName}）目前暂时停止实时浏览服务，请稍后再查看或切换至其他已开放小镇。`,
    switchTownCta: "切换小镇",
    becomeMerchantInTownCta: "成为商家",
    switchTownCartTitle: "切换小镇并清空咨询清单？",
    switchTownCartBody: (currentTown, nextTown, itemCount) =>
      `您当前的咨询清单中有 ${itemCount} 件来自 ${currentTown} 的商品。切换至 ${nextTown} 将清空清单，以确保商品来自同一小镇。`,
    switchTownCartConfirm: "清空清单并切换",
    switchTownCartCancel: "保留当前小镇",
    switchTownInquiriesSafeNote: "您已发送的咨询单与追踪记录会安全保留，不受影响。",
    allCategoriesLabel: "全部分类",
    businessCategoryLabel: "商户分类",
    changeTownCta: "切换小镇",
    selectedTownLabel: "当前选择小镇",
    townSuspendedNotice: (townName) =>
      `${townName} 目前暂时停止开放浏览。商家仍可在 Niaga AI 中注册或准备商品目录。`,
    freePlanBadge: "已验证 Niaga AI 入门方案",
    freePlanTitle: "免费体验 Niaga AI 入门方案",
    freePlanRm0Label: "RM0/月免费入门方案",
    freePlanOutletsLabel: (count) => `包含 ${count} 家活跃门店`,
    freePlanProductMgmt: "在 Niaga AI 统一管理商品",
    freePlanCashier: "在 Niaga AI Cashier 处理顾客咨询单",
    freePlanDirectOrdering: "支持与顾客直接接单",
    freePlanCommissionLabel: "Hi!Town 平台 0% 佣金",
    postalParentBadge: "邮区地名",
    postalParentTitle: (localityName) => `请为「${localityName}」选择正式小镇`,
    postalParentBody: (localityName, parentName) =>
      `${localityName} 属于 ${parentName} 的邮区范围，并非独立的 Hi!Town 开放站点。请选择 ${parentName} 或切换至其他马来西亚小镇继续浏览。`,
    postalParentSelectParentCta: (parentName) => `选择 ${parentName}`,
    postalParentMerchantNotice: (localityName, parentName) =>
      `${localityName} 属于 ${parentName} 的邮区范围。请先选择正式的 Hi!Town 小镇（如 ${parentName}）再前往商家注册。`,
    aliasMatchedLabel: (alias) => `别名：${alias}`,
    districtMatchedLabel: (district) => `县区：${district}`,
  },
  personalization: {
    save: "收藏",
    saved: "已收藏",
    removeSaved: "取消收藏",
    savedToFavourites: "已加入收藏",
    removedFromFavourites: "已取消收藏",
    saveMerchantAria: (name) => `收藏门店 ${name}`,
    unsaveMerchantAria: (name) => `取消收藏门店 ${name}`,
    saveProductAria: (name) => `收藏商品 ${name}`,
    unsaveProductAria: (name) => `取消收藏商品 ${name}`,
    yourFavouritesTitle: "我的收藏",
    yourFavouritesSubtitle: "您在本机收藏的本地实时好店与好物",
    continueExploringTitle: "继续逛逛",
    continueExploringSubtitle: "来自您最近逛过门店的新鲜推荐",
    recentlyViewedTitle: "最近浏览",
    recentlyViewedSubtitle: "快速回到您刚看过的本地好物",
    recommendedTitle: "猜您喜欢",
    recommendedSubtitle: "根据您在本镇的浏览与收藏记录智能匹配",
    discoverNewTitle: "发现新鲜好物",
    discoverNewSubtitle: "您还未逛过的本镇在售好物与门店",
    myHiTownTitle: "我的 Hi!Town",
    myHiTownSubtitle: "您在本机的本地探索概览",
    savedMerchantsTitle: "收藏门店",
    savedProductsTitle: "收藏商品",
    recentlyViewedHubTitle: "最近浏览",
    myRequestsHubTitle: "我的咨询单",
    myRequestsHubSubtitle: "查看店家回复并打开私密追踪链接",
    openRequestsCta: "查看咨询单",
    privacySettingsTitle: "隐私设置",
    localOnlyPrivacyNote:
      "收藏、最近浏览、小镇护照印章与偏好仅保存在本机浏览器（localStorage），无需注册账号。",
    clearBrowsingHistoryCta: "清除浏览记录",
    clearBrowsingHistoryDone: "已清除最近浏览记录。",
    clearPersonalizationCta: "清除个性化数据",
    clearPersonalizationDone: "已清除个性化数据，您的咨询单记录完好保留。",
    inquiriesPreservedNote:
      "清除个性化数据将重置收藏、浏览历史与探索印章，但会完整保留您的咨询单私密追踪凭证。",
    noSavedMerchants: "点击任意门店上的爱心即可收藏到这里。",
    noSavedProducts: "点击任意商品上的爱心即可收藏备用。",
    noRecentlyViewed: "您浏览过的门店和商品会自动显示在这里。",
    unavailableBadge: "暂不可用",
    removedListingNote: "当前实时目录中已无此项。",
    soldOutNote: "该门店目前暂缺此商品。",
    otherTownBadge: (townName) => `位于 ${townName}`,
    switchToViewCta: "切换小镇",
    removeCta: "移除",
    catalogUnavailableNote: "实时目录暂不可用，恢复后将自动核验收藏状态。",
    localExplorerTitle: "小镇探索家",
    townPassportTitle: "小镇护照",
    townPassportEmpty: "逛逛营业门店或浏览本地商品，即可集齐您的第一枚小镇印章。",
    townPassportStats: (outlets, items) => `${outlets} 家门店 · ${items} 件商品`,
    outletsVisitedLabel: "逛过门店",
    itemsExploredLabel: "看过商品",
    savedCountLabel: "已收藏",
    milestonesTitle: "探索成就",
    viewMilestonesCta: (unlocked, total) => `探索成就 (${unlocked}/${total})`,
    hideMilestonesCta: "收起",
    clearPersonalizationConfirmTitle: "确认清除本机个性化数据？",
    clearPersonalizationConfirmBody:
      "将清空收藏门店、收藏商品、浏览记录与小镇护照印章。您的咨询单私密追踪记录将完好保留。",
    clearPersonalizationConfirmCta: "确认清除",
    clearPersonalizationCancelCta: "取消",
    milestoneUnlockedToast: (title) => `解锁成就：${title}`,
    milestones: {
      first_spot: {
        title: "初次探店",
        description: "在 Hi!Town 逛了您的第一家本地门店",
      },
      curious_taster: {
        title: "好奇寻味者",
        description: "浏览了 3 件不同的本地好物",
      },
      local_regular: {
        title: "街坊常客",
        description: "逛了 3 家不同的本地门店",
      },
      neighborhood_pro: {
        title: "邻里达人",
        description: "逛了 5 家不同的本地门店",
      },
      town_hopper: {
        title: "小镇旅行家",
        description: "在 2 个及以上小镇集齐小镇护照印章",
      },
      favourite_curator: {
        title: "私藏清单家",
        description: "收藏了 3 个及以上本地门店或商品",
      },
    },
  },
  account: {
    cardTitle: "账号与云端同步",
    guestBadge: "访客模式",
    signedInBadge: "已登录",
    guestSubtitle: "无需注册即可自由逛店、本地收藏与提交咨询。登录账号即可跨设备自动同步并解锁探索经验与小镇护照。",
    signedInSubtitle: (email) => `已自动同步账号：${email}`,
    syncSaved: "已保存",
    syncSaving: "保存中…",
    syncOffline: (pending) => (pending > 0 ? `离线 · ${pending} 项待同步` : "离线"),
    syncRetryRequired: "需要重试",
    syncRetryCta: "重试同步",
    guestLocalPill: "仅本机",
    openAuthCta: "登录 / 创建账号",
    closeAuthCta: "收起",
    tabSignIn: "邮箱登录",
    tabSignUp: "创建账号",
    tabMagicLink: "免密链接",
    emailLabel: "电子邮箱",
    emailPlaceholder: "you@example.com",
    passwordLabel: "密码",
    passwordPlaceholder: "至少 8 位字符",
    displayNameLabel: "显示名称",
    displayNamePlaceholder: "例如：美玲 / 陈先生",
    signInCta: "使用邮箱登录",
    signUpCta: "免费创建账号",
    magicLinkCta: "发送免密登录链接",
    forgotPasswordCta: "忘记密码？",
    resetPasswordSent: "密码重置邮件已发送，请查收邮箱并设置新密码。",
    magicLinkSent: "免密登录链接已发送，请在本设备查收邮件点击登录。",
    signUpConfirmSent: "验证邮件已发送，请点击邮件中的确认链接完成注册登录。",
    signedInToast: "登录成功 — 您的 Hi!Town 数据将自动同步",
    signedOutToast: "已退出登录 — 您仍可作为访客继续浏览",
    profileSavedToast: "个人资料与偏好已保存",
    authConfirmedNotice: "邮箱链接验证成功，登录会话已生效。",
    recoveryPromptTitle: "设置新密码",
    newPasswordLabel: "新密码",
    updatePasswordCta: "更新密码",
    passwordUpdatedToast: "密码已成功更新",
    profileSectionTitle: "顾客资料",
    saveProfileCta: "保存资料",
    savingProfileCta: "保存中…",
    editProfileCta: "编辑资料",
    cancelEditCta: "取消",
    profileSaveFailedError: "暂时无法保存显示名称，已保留您输入的内容，请重试。",
    profileSaveOfflineError: "当前处于离线状态，恢复网络连接后即可保存显示名称。",
    displayNameEmptyError: "请先输入显示名称再保存。",
    magicLinkSendingCta: "正在发送免密链接…",
    magicLinkHintInvalidEmail: "请输入有效的电子邮箱地址以启用发送按钮。",
    magicLinkHintCaptchaPending: "请先完成上方的安全验证以启用发送按钮。",
    magicLinkHintCaptchaExpired: "安全验证已过期，请点击上方“重试”重新验证。",
    magicLinkHintCaptchaError: "安全验证加载失败，请点击上方“重试”后继续。",
    signOutCta: "退出登录",
    switchAccountHint: "如需切换账号，请先退出登录；下次登录将独立加载对应账号数据，绝不串号。",
    notifPrefsTitle: "通知偏好设置",
    notifPrefsSubtitle: "预设您希望接收的通知类型（自动保存至您的账号；浏览器推送通知尚未启用）。",
    notifInquiryUpdates: "咨询单进度更新",
    notifLocalDeals: "本地小镇优惠与精选",
    notifTownLaunches: "马来西亚新小镇上线通知",
    notifPushInactiveNote: "仅保存偏好记录 — 网页推送通知（Web Push）暂未启用。",
    deleteAccountCta: "删除账号与云端数据",
    deleteAccountConfirmTitle: "确定永久删除您的 Hi!Town 账号？",
    deleteAccountConfirmBody: "此操作将永久清除云端账号、收藏、咨询清单、小镇护照与个人资料；已发送给商家的咨询记录不受影响。",
    deleteAccountConfirmCta: "确认永久删除",
    deleteAccountDoneToast: "账号与云端数据已删除。",
    levelLabel: (level) => `Lv.${level}`,
    xpLabel: (xp) => `${xp} 经验`,
    levelNames: {
      1: "邻里新朋友",
      2: "本地探索家",
      3: "小镇百事通",
      4: "社区向导",
      5: "大马漫游者",
      6: "Hi!Town 传奇探索者",
    },
    guestPreviewBadge: "探索体验预览",
    guestPreviewTitle: "解锁探索经验、成就徽章与小镇护照",
    guestPreviewBody: "免费注册 Hi!Town 账号，即可获得官方验证探索经验、收集全马小镇护照印章并跨设备自动同步收藏。",
    guestPreviewCta: "注册 / 登录以解锁",
    guestPreviewMilestonesHint: "以下为可解锁成就预览 — 登录账号后即可开始累计官方验证进度。",
    errorInvalidEmail: "请输入有效的电子邮箱地址。",
    errorShortPassword: "密码长度需至少 8 位字符。",
    errorCaptchaRequired: "请先完成安全验证后再继续。",
    errorCaptchaExpired: "安全验证已过期，请重新完成验证。",
    errorCaptchaFailed: "安全验证加载失败，请检查网络后重试。",
    retryCaptchaCta: "重试",
    errorGeneric: "暂时无法完成请求，请稍后再试。",
    lastSyncedLabel: (time) => `上次保存 ${time}`,
  },
  gamification: {
    missionsTitle: "本地探索任务",
    missionsSubtitle: "在线浏览真实已发布本地商家与商品，赚取非金融探索经验值。",
    missionsCompletedCount: (done, total) => `已完成 ${done}/${total}`,
    missionCompletedBadge: "已完成",
    missionInProgressBadge: "进行中",
    missionActionCta: "去探索",
    missionCompletedToast: (title, xp) => `任务完成：${title}（+${xp} XP）`,
    xpGainLabel: (xp) => `+${xp} XP`,
    nextLevelLabel: (level, title) => `下一级：Lv.${level} · ${title}`,
    xpToNextLabel: (xp) => `距离升级还差 ${xp} XP`,
    maxLevelBadge: "已达最高探索等级",
    earnedAchievementsTitle: "已获得成就",
    upcomingAchievementsTitle: "待解锁成就",
    noEarnedAchievementsYet: "登录账号并浏览本地商家与商品，即可解锁你的第一枚成就徽章。",
    allAchievementsUnlocked: "已解锁全部当前活跃成就！",
    viewAllMissionsCta: "查看任务与小镇护照",
    noEligibleMissionsNote: "随着本镇更多商家上线，新的探索任务将自动开放。",
    nonFinancialFootnote: "探索经验与徽章仅用于记录本地探索乐趣，不具备任何现金或货币价值。",
  },
  aiDiscovery: {
    badge: "Hi!Town AI",
    title: "问问 Hi!Town AI",
    subtitle: (townName) =>
      `告诉我你在${townName}想吃什么或预算多少 —— 基于 Hi!Town 真实商家目录推荐。`,
    exploreToggleOpen: "问问 Hi!Town AI",
    exploreToggleClose: "收起 AI",
    inputPlaceholder: "例如：RM15以内的早餐、附近鸡饭，或现在还开着的咖啡店...",
    sendCta: "发送",
    cancelCta: "取消",
    loadingText: "正在查询 Hi!Town 实时商家与菜单...",
    newChatCta: "新对话",
    budgetLabel: "预算：",
    budgetAny: "不限",
    budgetUnderRm: (rm) => `≤ RM${rm}`,
    suggestedTitle: "试试这样问",
    suggestedPrompts: [
      "找 RM15 以内的早餐",
      "附近哪里有好吃的鸡饭？",
      "RM50 适合一家四口的餐点推荐",
      "推荐一些和我平常收藏不一样的新选择",
    ],
    merchantsHeading: "推荐商家",
    productsHeading: "推荐餐点与商品",
    viewShopCta: "进入店铺",
    viewItemCta: "查看菜单",
    estimatedBudgetBadge: "预估预算",
    estimatedTotalLabel: (totalFormatted, budgetRm) =>
      `预估 ${totalFormatted}（预算 RM${budgetRm} 内）`,
    followUpTitle: "继续追问",
    groundedFootnote:
      "推荐结果仅基于 Hi!Town 已核实的真实目录数据，实际库存与外送费以商家确认为准。",
    errorUnavailableTitle: "Hi!Town AI 暂时不可用",
    errorUnavailableBody: "请稍后重试，或直接前往“发现”页面浏览所有本地商家与菜单。",
    retryCta: "重试",
    browseExploreCta: "浏览发现页",
    cancelledNotice: "已取消本次查询。",
    signInRequiredTitle: "登录后即可使用 Hi!Town AI",
    signInRequiredBody:
      "免费注册或登录 Hi!Town 账号即可向 AI 咨询本地美食与商家推荐。访客依然可以在“发现”页面自由浏览所有商家和菜单。",
    signInCta: "登录 / 创建账号",
    disabledTitle: "Hi!Town AI 暂未开放",
    disabledBody:
      "AI 探索功能目前处于关闭状态。您仍可照常使用首页和“发现”页面的本地商家与菜单搜索功能。",
    quotaReachedTitle: "今日 AI 探索次数已达上限",
    concurrencyBusyTitle: "请等待当前 AI 查询完成",
    voice: {
      speakCta: "语音",
      stopListeningCta: "停止",
      cancelListeningCta: "取消",
      listeningLabel: (langLabel) => `正在聆听（${langLabel}）…`,
      listeningHint: "请清晰说出一句简短问题，说完后点击“停止”。",
      reviewBeforeSendHint: "请核对或修改上方文字，确认无误后再点击“发送”。",
      spokenLanguageLabel: "语音语言：",
      languageNames: {
        en: "English",
        bm: "Bahasa Melayu",
        zh: "中文",
      },
      disclosureTitle: "使用语音输入前提示",
      disclosureBody:
        "Hi!Town 仅在本设备上测量麦克风音量。浏览器可能会将语音发送给其识别服务。Hi!Town 不会录制、存储或上传音频。只有您检查并发送的文字才会传给 Hi!Town AI。",
      disclosureContinueCta: "继续并开始说话",
      disclosureTypeInsteadCta: "改用文字输入",
      privacyFootnote:
        "音量数据仅保留在本设备。浏览器可能使用在线语音服务。Hi!Town AI 仅接收您发送的文字。",
      unsupportedNotice:
        "当前浏览器不支持语音输入，您仍可随时直接输入文字提问。",
      errorPermissionDenied:
        "未授予麦克风权限。您可以在浏览器设置中开启麦克风权限，或直接输入文字提问。",
      errorNoMicrophone:
        "未检测到可用麦克风，请检查设备设置或直接输入文字。",
      errorNoSpeech:
        "未听到语音内容。请靠近麦克风重试，或直接输入文字提问。",
      errorTimeout:
        "聆听超时，未识别到问题。请点击“语音”重试或直接输入文字。",
      errorNetwork:
        "语音识别暂时无法连接网络，请检查网络后重试或直接输入文字。",
      errorLanguageNotSupported:
        "当前浏览器的语音服务不支持所选语言，请切换语音语言或直接输入文字。",
      errorInterrupted:
        "语音输入已中断，请点击“语音”重试或直接输入文字。",
      errorGeneric:
        "暂时无法识别语音，请重试或直接输入文字提问。",
      cancelledNotice: "已取消语音输入，未消耗任何 AI 额度。",
      listenCta: "朗读",
      stopSpeakingCta: "停止",
      replayCta: "重听",
      speakingStatus: "正在朗读回复…",
      playbackUnavailableNotice: "当前浏览器不支持语音朗读。",
      playbackNoMatchingVoiceNotice: (langLabel) =>
        `当前设备没有可用的${langLabel}语音包，请直接阅读上方文字回复。`,
      playbackErrorNotice: "暂时无法朗读回复，请稍后再试。",
    },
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
    EVENT_NOT_FOUND: "该社区活动目前不可用或已下架。",
    VALIDATION_ERROR: "请检查您的联系方式与已选商品后重试。",
    INTERNAL_ERROR: "系统开小差了，请稍后再试。",
  },
  events: {
    happeningInTownTitle: "镇上近期活动",
    happeningInTownSubtitle: (townName) => `${townName} 经审核的社区活动与公开市集`,
    seeAllEvents: "查看全部活动",
    directoryTitle: "社区活动",
    directorySubtitle: (townName) => `${townName} 近期公开社区活动`,
    policyExplanation:
      "探索经 Hi!Town 审核的真实社区活动、本地市集、节庆、工作坊与公开活动。",
    communityPolicyLink: "社区活动准则",
    submissionTermsLink: "活动提交条款",
    organizerPromptTitle: "正在筹办社区活动？提交您的活动以供审核。",
    organizerPromptBody:
      "仅限已验证主办方发布真实的公开社区活动（不接受私人聚会或单一店铺促销）。所有活动上线前均须经由 Niaga AI 运营审核批准。",
    organizerSubmitCta: "通过 Niaga AI 提交",
    organizerRegisterCta: "在 Niaga AI 注册",
    organizerGuideNote:
      "现有主办方：请登录您的 Niaga AI 后台提交（Hi!Town Marketplace → Hi!Town Events）。",
    organizerNewNote:
      "新主办方：请先通过 Niaga AI 入驻流程注册账号，完成后即可提交活动审核。",
    searchPlaceholder: "搜索市集、工作坊、节庆或场地...",
    dateFromLabel: "开始日期",
    dateToLabel: "结束日期",
    clearFilters: "重置筛选",
    loadMore: "加载更多活动",
    loadingMore: "加载中...",
    initialLoading: "正在查找近期社区活动...",
    emptyTitle: (townName) => `${townName} 暂无近期社区活动`,
    emptyBody: "欢迎稍后再来查看经审核的本地市集、工作坊、节庆与邻里聚会。",
    emptyFilteredTitle: "未找到符合条件的活动",
    emptyFilteredBody: "请尝试清除筛选条件、调整日期范围或更换关键词。",
    errorTitle: "社区活动暂时无法加载",
    errorBody: "目前无法获取最新社区活动列表，请稍后重试。",
    networkErrorTitle: "网络连接中断",
    networkErrorBody: "请检查您的网络连接后点击重试。",
    cursorExpiredBody: "活动列表已更新，请点击重试重新加载。",
    retryCta: "重试",
    disabledTitle: "社区活动频道尚未开放",
    disabledBody: "Hi!Town 正在筹备经审核的社区活动探索功能，欢迎先逛逛镇上的本地商家与美食。",
    backToHome: "返回首页",
    backToEvents: "全部活动",
    unavailableTitle: "活动不可用",
    unavailableBody: "该社区活动可能已结束、已取消、已撤回，或在该城镇不再开放。",
    devPreviewBadge: "本地开发预览",
    multiDayBadge: "多日活动",
    statusScheduled: "即将开始",
    statusOngoing: "进行中",
    statusEnded: "已结束",
    feeLabel: "参与费用",
    feeFree: "免费",
    feeNotSpecified: "费用未注明",
    dateAndTimeLabel: "日期与时间（马来西亚时间）",
    venueLabel: "地点",
    organizerLabel: "主办方",
    descriptionLabel: "活动详情",
    accessibilityLabel: "无障碍信息",
    nearbyFacilitiesLabel: "周边设施",
    contactOrganizerLabel: "联系主办方",
    contactNotProvided: "主办方未提供公开电话或 WhatsApp 联系方式。",
    callOrganizer: "致电",
    whatsappOrganizer: "WhatsApp",
    getDirections: "导航前往",
    shareEvent: "分享",
    linkCopied: "链接已复制",
    directArrangementNote:
      "本页面仅为社区活动资讯展示。报名、咨询及任何参与费用均由参与者直接与主办方接洽，Hi!Town 不售票、不代收款，也不保证名额。",
    reportEventLink: "举报此活动",
    allCategories: "全部类型",
    categories: {
      market: "市集",
      festival: "节庆",
      workshop: "工作坊",
      community: "社区",
      other: "其他",
    },
    timeframes: {
      all: "全部近期",
      now: "进行中",
      today: "今天",
      tomorrow: "明天",
      weekend: "本周末",
      week: "未来7天",
    },
    rankingTiers: {
      happening_now: "进行中",
      today: "今天",
      tomorrow: "明天",
      this_weekend: "本周末",
      coming_up_7d: "即将到来",
      upcoming: "近期活动",
      ended: "已结束",
    },
  },
  location: {
    findNearby: "找附近",
    nearbyActive: "已定位",
    useMyLocation: "使用我的位置",
    refreshLocation: "刷新位置",
    clearLocation: "清除位置",
    locating: "正在获取位置…",
    tryAgain: "重试",
    browseManually: "手动浏览",
    discoverMode: "发现",
    nearbyMode: "附近",
    nearbyModeTitle: (townName) => `${townName} 附近门店`,
    nearbyModePromptTitle: "查找离您更近的门店",
    nearbyModePromptBody: (townName) =>
      `仅在本次会话中共享当前位置，按大约直线距离为您排列 ${townName} 门店。`,
    sessionPrivacyNote:
      "仅在当前浏览器会话中用于估算距离，不会被保存或上传共享。",
    approximateNote: "大约直线距离",
    distanceFilterLabel: "距离",
    withinKm: (km) => `${km} 公里内`,
    anyDistance: "不限距离",
    lowAccuracyNote: (accuracyMeters) =>
      `当前定位精度较低（约 ${Math.round(accuracyMeters)} 米），估算距离可能略有偏差。`,
    staleLocationNote:
      "您的定位已超过 10 分钟，点击“刷新位置”获取最新估算距离。",
    unknownLocationSectionTitle: "暂未公布地图坐标的门店",
    unknownLocationSectionNote:
      "这些门店仍在当前城镇正常营业，但暂未公布精确地图坐标。",
    unknownLocationBadge: "距离暂不可用",
    noOutletsWithinRadius: (km, townName) =>
      `在 ${townName} 距离 ${km} 公里内未找到已公布坐标的门店。`,
    showAnyDistance: "显示不限距离",
    errorDenied:
      "未授予位置权限。您可以继续手动浏览，或在浏览器设置中开启位置权限。",
    errorUnavailable:
      "目前无法获取定位，请稍后重试或手动浏览附近门店。",
    errorTimeout:
      "获取位置超时，请点击重试或继续手动浏览。",
    errorUnsupported:
      "当前浏览器不支持定位服务，您仍可按城镇浏览所有门店。",
    errorOffline:
      "您当前似乎处于离线状态，请在网络恢复后重试。",
    areYouNearTown: (townName, distanceKm) =>
      `您在 ${townName} 附近吗？（约 ${Math.max(1, Math.round(distanceKm))} 公里）`,
    switchTownCta: (townName) => `切换到 ${townName}`,
    stayHereCta: "留在当前城镇",
    suggestedTownComingSoonNote: (townName) =>
      `${townName} 目前为即将上线城镇，暂未开放本地门店浏览。`,
    suggestedTownSuspendedNote: (townName) =>
      `${townName} 目前暂停在线浏览，请稍后再试。`,
    locationSectionTitle: "位置与导航",
    addressUnavailable: "该门店暂未提供公开街道地址。",
    getDirections: "导航前往",
    directionsUnavailable: "门店公布公开地址或地图坐标后即可使用导航。",
    verificationUnverified: "未验证",
    verificationMerchantDeclared: "商家申报",
    verificationIndependentlyVerified: "独立核实",
    addressVerifiedCoordsMissingNote:
      "已记录公开地址，但精确地图坐标尚未公布。",
    recordedOn: (date) => `更新于 ${date}`,
    accessibilitySectionTitle: "无障碍设施",
    accessibilityDisclaimer:
      "信息来自商家申报或独立核实记录，实际情况可能变动，如有特殊需求请直接向门店确认。",
    accessibilityYes: "有",
    accessibilityNo: "无",
    accessibilityUnknown: "未提供信息",
    accessibilityNoneDisclosed: "该门店暂未提供无障碍设施信息。",
    accessibilityUndisclosedToggle: (count) => `另有 ${count} 项未提供信息`,
    accessibilityLabels: {
      wheelchair_accessible_entrance: "轮椅无障碍入口",
      wheelchair_accessible_seating: "轮椅无障碍座位",
      accessible_toilet: "无障碍洗手间",
      step_free_access: "无台阶通道",
      oku_parking: "残障人士（OKU）停车位",
      family_friendly_facilities: "家庭友好设施",
      baby_changing_facilities: "母婴护理台",
    },
    facilitiesSectionTitle: "附近设施",
    facilitiesNoneDisclosed: "该门店暂未提供店内或附近设施信息。",
    facilitiesDisclaimer:
      "设施信息来自商家申报或独立核实，实际情况可能变动。祈祷室信息不代表清真认证或商家归属。",
    onsiteBadge: "店内",
    nearbyBadge: "附近",
    distanceFromOutlet: (compactDist) => `距门店${compactDist}`,
    facilityDirectionsCta: "导航",
    facilityDirectionsUnavailable: "暂未提供地图坐标",
    facilityTypes: {
      onsite_surau: "店内祈祷室",
      nearby_surau: "附近祈祷室",
      public_parking: "公共停车位",
      accessible_parking: "无障碍停车位",
      nearby_public_toilets: "附近公共洗手间",
    },
    filtersToggleLabel: "设施与无障碍",
    clearFacilityFilters: "清除设施筛选",
    noFacilityMatchesTitle: "暂无符合所选设施或无障碍条件的门店",
    noFacilityMatchesBody:
      "筛选仅显示已明确披露相关信息的门店。请尝试减少筛选条件以查看本镇所有商家。",
    filterChips: {
      surau: "祈祷室（店内/附近）",
      parking: "停车位信息",
      nearby_public_toilets: "附近公共洗手间",
      wheelchair_accessible_entrance: "轮椅入口",
      step_free_access: "无台阶通道",
      accessible_toilet: "无障碍洗手间",
      oku_parking: "OKU 停车位",
      family_friendly_facilities: "家庭友好",
      baby_changing_facilities: "母婴护理台",
      wheelchair_accessible_seating: "轮椅座位",
    },
  },
};

export const DICTIONARIES: Record<Locale, Dictionary> = { en, bm, zh };

export const AI_CONTEXTUAL_DISCOVERY_COPY = {
  en: {
    prompts: [
      "Find shops near me",
      "Find breakfast below RM15",
      "Find shops with a disclosed nearby surau",
      "Find shops with step-free access and OKU parking",
    ],
    eventsPrompt: "What community events are on this weekend?",
    eventsHeading: "Community events",
    nearbyRanked: "Sorted by approximate straight-line distance among these results.",
    nearbyTown: "Showing town-based matches.",
  },
  bm: {
    prompts: [
      "Cari kedai dekat saya",
      "Cari sarapan bawah RM15",
      "Ada kedai makan yang berdekatan dengan surau?",
      "Cari kedai dengan akses tanpa tangga dan parkir OKU",
    ],
    eventsPrompt: "Apakah acara komuniti pada hujung minggu ini?",
    eventsHeading: "Acara komuniti",
    nearbyRanked: "Hasil ini diisih mengikut anggaran jarak garis lurus.",
    nearbyTown: "Memaparkan padanan berdasarkan bandar.",
  },
  zh: {
    prompts: [
      "找我附近的店铺",
      "找低于RM15的早餐",
      "找附近有祈祷室的商家",
      "找无台阶入口并设有无障碍停车位的商家",
    ],
    eventsPrompt: "这个周末有什么社区活动？",
    eventsHeading: "社区活动",
    nearbyRanked: "这些结果按估算直线距离排序。",
    nearbyTown: "按城镇显示匹配结果。",
  },
} as const;

export const AI_MICROPHONE_COPY = {
  en: {
    phases: {
      connecting: "Connecting microphone",
      microphone_ready: "Microphone ready",
      listening: "Listening for sound",
      sound: "Sound detected",
      speech: "Speech detected",
      processing: "Processing speech",
    },
    englishUs: "English (US)",
    meterLabel: "Microphone input level",
    meterUnavailable: "Live levels are unavailable in this recognition mode.",
    testMicrophone: "Test microphone",
    testReady: "Testing microphone input",
    testHint: "Speak or make a sound. The test ends automatically and does not use speech recognition.",
    testHeardSound: "Sound reached the browser. Try speaking again or change your voice language.",
    testNoSound: "No sound reached the browser during the test. Check the selected microphone and Windows or device input settings.",
    microphoneInput: "Microphone",
    defaultInput: "Device default",
    unnamedInput: (number: number) => "Microphone " + number,
    noSound: "The microphone opened, but no sound was detected. Test your input or check which microphone is selected.",
    soundWithoutSpeech: "Your microphone picked up sound, but speech was not recognized. Try again or change your voice language.",
    noTranscript: "The browser detected speech but did not return text. Try again or switch voice language.",
    initializationTimeout: "The microphone did not start in time. Check the browser permission prompt and try again.",
    recognitionUnavailable: "Browser speech recognition is unavailable in this session. Test your microphone or type your question.",
    captureBusy: "A microphone request is already pending. Close the browser permission prompt before trying again.",
    languageUnavailable: "Recognition could not use this language. Try another option, such as English (US), or type your question.",
  },
  bm: {
    phases: {
      connecting: "Menyambungkan mikrofon",
      microphone_ready: "Mikrofon sedia",
      listening: "Menunggu bunyi",
      sound: "Bunyi dikesan",
      speech: "Pertuturan dikesan",
      processing: "Memproses pertuturan",
    },
    englishUs: "Bahasa Inggeris (AS)",
    meterLabel: "Aras input mikrofon",
    meterUnavailable: "Aras bunyi langsung tidak tersedia dalam mod pengecaman ini.",
    testMicrophone: "Uji mikrofon",
    testReady: "Menguji input mikrofon",
    testHint: "Bercakap atau buat bunyi. Ujian tamat secara automatik tanpa menggunakan pengecaman pertuturan.",
    testHeardSound: "Pelayar menerima bunyi. Cuba bercakap lagi atau tukar bahasa pertuturan.",
    testNoSound: "Tiada bunyi diterima semasa ujian. Semak pilihan mikrofon dan tetapan input peranti.",
    microphoneInput: "Mikrofon",
    defaultInput: "Lalai peranti",
    unnamedInput: (number: number) => "Mikrofon " + number,
    noSound: "Mikrofon dibuka tetapi tiada bunyi dikesan. Uji input atau semak pilihan mikrofon.",
    soundWithoutSpeech: "Mikrofon menerima bunyi tetapi pertuturan tidak dikenali. Cuba lagi atau tukar bahasa pertuturan.",
    noTranscript: "Pelayar mengesan pertuturan tetapi tidak menghasilkan teks. Cuba lagi atau tukar bahasa.",
    initializationTimeout: "Mikrofon tidak bermula dalam masa yang ditetapkan. Semak gesaan kebenaran pelayar.",
    recognitionUnavailable: "Pengecaman pertuturan pelayar tidak tersedia dalam sesi ini. Uji mikrofon atau taip soalan.",
    captureBusy: "Permintaan mikrofon masih belum selesai. Tutup gesaan kebenaran pelayar sebelum mencuba lagi.",
    languageUnavailable: "Bahasa ini tidak dapat dikenali. Cuba pilihan lain seperti Bahasa Inggeris (AS) atau taip soalan.",
  },
  zh: {
    phases: {
      connecting: "正在连接麦克风",
      microphone_ready: "麦克风已就绪",
      listening: "正在等待声音",
      sound: "已检测到声音",
      speech: "已检测到语音",
      processing: "正在处理语音",
    },
    englishUs: "英语（美国）",
    meterLabel: "麦克风输入音量",
    meterUnavailable: "当前识别模式不提供实时音量。",
    testMicrophone: "测试麦克风",
    testReady: "正在测试麦克风输入",
    testHint: "请说话或发出声音。测试会自动结束，且不会进行语音识别。",
    testHeardSound: "浏览器已接收到声音。请重试语音输入或切换语言。",
    testNoSound: "测试期间浏览器没有收到声音。请检查所选麦克风和设备的输入设置。",
    microphoneInput: "麦克风",
    defaultInput: "设备默认",
    unnamedInput: (number: number) => "麦克风 " + number,
    noSound: "麦克风已开启，但未检测到声音。请测试输入或检查所选麦克风。",
    soundWithoutSpeech: "麦克风接收到了声音，但未能识别语音。请重试或切换语音语言。",
    noTranscript: "浏览器检测到了语音，但没有返回文字。请重试或切换语言。",
    initializationTimeout: "麦克风未能及时启动。请检查浏览器权限提示后重试。",
    recognitionUnavailable: "当前会话无法使用浏览器语音识别。请测试麦克风或直接输入问题。",
    captureBusy: "仍有麦克风请求未完成。请关闭浏览器权限提示后重试。",
    languageUnavailable: "无法使用此语言识别。请尝试英语（美国）等其他选项，或直接输入问题。",
  },
} as const;

export const AI_DISCOVERY_QUOTA_COPY = {
  en: {
    modelTitle: "AI-assisted question limit reached",
    modelMessage: "New AI-assisted questions are paused until the daily reset. You can still open menus, use eligible follow-ups, or browse Explore.",
    directTitle: "Catalog follow-up limit reached",
    directMessage: "Catalog follow-ups are paused until the daily reset. You can open the full menu or browse Explore.",
  },
  bm: {
    modelTitle: "Had soalan berbantu AI telah dicapai",
    modelMessage: "Soalan berbantu AI baharu dijeda sehingga had harian ditetapkan semula. Anda masih boleh membuka menu, menggunakan tindakan susulan yang tersedia atau melayari Teroka.",
    directTitle: "Had tindakan susulan katalog telah dicapai",
    directMessage: "Tindakan susulan katalog dijeda sehingga had harian ditetapkan semula. Anda boleh membuka menu penuh atau melayari Teroka.",
  },
  zh: {
    modelTitle: "AI 辅助提问已达上限",
    modelMessage: "每日额度重置前，暂无法处理新的 AI 辅助问题。你仍可查看菜单、使用可用的后续操作，或浏览「探索」。",
    directTitle: "目录后续操作已达上限",
    directMessage: "每日额度重置前，目录后续操作暂不可用。你仍可查看完整菜单或浏览「探索」。",
  },
} as const;

export const AI_FLOATING_CHAT_COPY = {
  en: {
    launcherCompactLabel: "Ask AI",
    minimizeCta: "Minimize",
    closeCta: "Close",
    expandCta: "Expand",
    compactCta: "Compact",
    jumpToLatestCta: "Jump to latest",
    budgetShort: (rm: number | null, anyLabel: string) =>
      rm === null ? anyLabel : `≤ RM${rm}`,
    voiceLangShort: (label: string) => label,
    composerHintDesktop: "Enter to send · Shift+Enter for new line",
    pendingBadgeAria: "Response in progress",
    loadingAssistantAria: "Loading Hi!Town AI assistant",
  },
  bm: {
    launcherCompactLabel: "Tanya AI",
    minimizeCta: "Minimumkan",
    closeCta: "Tutup",
    expandCta: "Besarkan",
    compactCta: "Padat",
    jumpToLatestCta: "Ke mesej terkini",
    budgetShort: (rm: number | null, anyLabel: string) =>
      rm === null ? anyLabel : `≤ RM${rm}`,
    voiceLangShort: (label: string) => label,
    composerHintDesktop: "Enter untuk hantar · Shift+Enter untuk baris baharu",
    pendingBadgeAria: "Jawapan sedang diproses",
    loadingAssistantAria: "Memuatkan pembantu AI Hi!Town",
  },
  zh: {
    launcherCompactLabel: "问 AI",
    minimizeCta: "收起",
    closeCta: "关闭",
    expandCta: "放大",
    compactCta: "紧凑",
    jumpToLatestCta: "回到底部",
    budgetShort: (rm: number | null, anyLabel: string) =>
      rm === null ? anyLabel : `≤ RM${rm}`,
    voiceLangShort: (label: string) => label,
    composerHintDesktop: "按 Enter 发送 · Shift+Enter 换行",
    pendingBadgeAria: "正在获取回复",
    loadingAssistantAria: "正在加载 Hi!Town AI 助手",
  },
} as const;
