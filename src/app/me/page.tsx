"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Compass,
  Download,
  Globe,
  Heart,
  History,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { AccountSyncSection } from "@/components/AccountSyncSection";
import { useApp } from "@/components/AppProvider";
import { usePwa } from "@/components/PwaProvider";
import { TopHeader } from "@/components/TopHeader";
import { useCatalogFreshness } from "@/components/useCatalogFreshness";
import {
  evaluateClientCatalogFreshness,
  hasDistinctOutletName,
} from "@/lib/catalog-freshness";
import { formatMYR, pickLocalized, PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import {
  computeExplorerSummary,
  resolveSavedMerchants,
  resolveSavedProducts,
  type DiscoveryMilestoneId,
} from "@/lib/personalization";
import { normalizeTownId } from "@/lib/pricing";
import type { Locale, MerchantOutletCard, ProductWithOutlet, Town } from "@/types/hitown";

const LOCALE_OPTIONS: Array<{ id: Locale; title: string; shortLabel: string }> = [
  { id: "en", title: "English", shortLabel: "EN" },
  { id: "bm", title: "Bahasa Melayu", shortLabel: "BM" },
  { id: "zh", title: "简体中文", shortLabel: "中文" },
];

const MILESTONE_ORDER: DiscoveryMilestoneId[] = [
  "first_spot",
  "curious_taster",
  "local_regular",
  "neighborhood_pro",
  "town_hopper",
  "favourite_curator",
];

export default function MePage() {
  const {
    hydrated,
    locale,
    setLocale,
    townId,
    requestTownChange,
    recentTownIds,
    towns,
    categories,
    liveTownCatalog,
    expireLiveTownCatalog,
    fetchLiveTownCatalog,
    openTownPicker,
    guestInquiries,
    clearGuestInquiries,
    personalization,
    toggleFavouriteMerchant,
    toggleFavouriteProduct,
    clearBrowsingHistory,
    clearPersonalizationData,
    authUser,
    consumerProfile,
    updateConsumerProfile,
    t,
  } = useApp();
  const {
    appVersion,
    swVersion,
    isOnline,
    isStandalone,
    canInstallNative,
    iosInfo,
    updateAvailable,
    checkingUpdates,
    triggerInstall,
    checkForUpdates,
    applyAppUpdate,
  } = usePwa();

  const normalizedTownId = normalizeTownId(townId);
  const activeTown = resolveKnownTown(normalizedTownId, towns);
  const recentTowns = recentTownIds
    .map((id) => towns.find((item) => normalizeTownId(item.id) === normalizeTownId(id)))
    .filter((item): item is Town => Boolean(item));

  const [catalogCards, setCatalogCards] = useState<MerchantOutletCard[]>(
    liveTownCatalog && liveTownCatalog.townId === normalizedTownId ? liveTownCatalog.merchantCards : []
  );
  const [catalogProducts, setCatalogProducts] = useState<ProductWithOutlet[]>(
    liveTownCatalog && liveTownCatalog.townId === normalizedTownId ? liveTownCatalog.products : []
  );
  const [catalogUnavailable, setCatalogUnavailable] = useState(
    Boolean(liveTownCatalog && liveTownCatalog.townId === normalizedTownId && liveTownCatalog.expired)
  );
  const [catalogFetchedAtMs, setCatalogFetchedAtMs] = useState<number | null>(
    liveTownCatalog && liveTownCatalog.townId === normalizedTownId ? liveTownCatalog.fetchedAtMs : null
  );
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [milestonesExpanded, setMilestonesExpanded] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearedInquiries, setClearedInquiries] = useState(false);
  const [clearedHistory, setClearedHistory] = useState(false);
  const [clearedPersonalization, setClearedPersonalization] = useState(false);
  const [updateCheckNote, setUpdateCheckNote] = useState<string | null>(null);

  const hasSavedOrRecentInActiveTown = useMemo(() => {
    return (
      personalization.favourite_merchants.some((m) => normalizeTownId(m.town_id) === normalizedTownId) ||
      personalization.favourite_products.some((p) => normalizeTownId(p.town_id) === normalizedTownId) ||
      personalization.recent_outlets.some((o) => normalizeTownId(o.town_id) === normalizedTownId) ||
      personalization.recent_products.some((p) => normalizeTownId(p.town_id) === normalizedTownId)
    );
  }, [personalization, normalizedTownId]);

  const refreshMeCatalog = useCallback(
    async (forceRefresh = false) => {
      if (activeTown.status !== "active") return;
      setLoadingCatalog(true);
      try {
        const result = await fetchLiveTownCatalog(normalizedTownId, { forceRefresh });
        setCatalogCards(result.merchantCards);
        setCatalogProducts(result.products);
        setCatalogUnavailable(!result.ok);
        if (result.ok) {
          setCatalogFetchedAtMs(result.fetchedAtMs);
        }
      } finally {
        setLoadingCatalog(false);
      }
    },
    [activeTown.status, fetchLiveTownCatalog, normalizedTownId]
  );

  // Reuse AppProvider's fresh catalog snapshot if present; fetch `/api/catalog` ONLY if cold/stale & needed
  useEffect(() => {
    if (!hydrated) return;
    if (activeTown.status !== "active") {
      setCatalogCards([]);
      setCatalogProducts([]);
      setCatalogUnavailable(false);
      setCatalogFetchedAtMs(null);
      return;
    }

    const sharedMatches = liveTownCatalog && liveTownCatalog.townId === normalizedTownId;
    const sharedFreshness = sharedMatches
      ? evaluateClientCatalogFreshness(liveTownCatalog.fetchedAtMs)
      : "expired";

    if (sharedMatches && sharedFreshness === "fresh") {
      setCatalogCards(liveTownCatalog.merchantCards);
      setCatalogProducts(liveTownCatalog.products);
      setCatalogUnavailable(liveTownCatalog.expired);
      setCatalogFetchedAtMs(liveTownCatalog.fetchedAtMs);
      return;
    }

    if (sharedMatches && sharedFreshness === "expired") {
      setCatalogCards([]);
      setCatalogProducts([]);
      setCatalogUnavailable(true);
    }

    if (!hasSavedOrRecentInActiveTown) {
      return;
    }

    let active = true;
    setLoadingCatalog(true);

    fetchLiveTownCatalog(normalizedTownId, { forceRefresh: sharedFreshness !== "fresh" })
      .then((result) => {
        if (!active) return;
        setCatalogCards(result.merchantCards);
        setCatalogProducts(result.products);
        setCatalogUnavailable(!result.ok);
        if (result.ok) {
          setCatalogFetchedAtMs(result.fetchedAtMs);
        }
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, [
    hydrated,
    activeTown.status,
    normalizedTownId,
    liveTownCatalog,
    hasSavedOrRecentInActiveTown,
    fetchLiveTownCatalog,
  ]);

  const handleCatalogExpire = useCallback(() => {
    setCatalogCards([]);
    setCatalogProducts([]);
    setCatalogUnavailable(true);
    expireLiveTownCatalog(normalizedTownId);
  }, [expireLiveTownCatalog, normalizedTownId]);

  useCatalogFreshness({
    enabled:
      hydrated &&
      activeTown.status === "active" &&
      hasSavedOrRecentInActiveTown &&
      catalogFetchedAtMs !== null,
    fetchedAtMs: catalogFetchedAtMs,
    isRefreshing: loadingCatalog,
    onBackgroundRefresh: () => {
      void refreshMeCatalog(true);
    },
    onExpire: handleCatalogExpire,
  });

  const activeCategoryIdSet = useMemo(
    () => new Set(categories.map((c) => c.id)),
    [categories]
  );

  const validationCtx = useMemo(
    () => ({
      townId: normalizedTownId,
      townStatus: activeTown.status,
      catalogExpired: catalogUnavailable || !isOnline,
      activeCategoryIds: activeCategoryIdSet,
      merchantCards: catalogCards,
      products: catalogProducts,
    }),
    [
      normalizedTownId,
      activeTown.status,
      catalogUnavailable,
      isOnline,
      activeCategoryIdSet,
      catalogCards,
      catalogProducts,
    ]
  );

  const resolvedMerchants = useMemo(
    () => resolveSavedMerchants(personalization.favourite_merchants, validationCtx),
    [personalization.favourite_merchants, validationCtx]
  );

  const resolvedProducts = useMemo(
    () => resolveSavedProducts(personalization.favourite_products, validationCtx),
    [personalization.favourite_products, validationCtx]
  );

  const recentLiveMerchants = useMemo(() => {
    if (activeTown.status !== "active" || catalogUnavailable || !isOnline) return [];
    const byOutlet = new Map(catalogCards.map((c) => [c.outlet.id, c]));
    return personalization.recent_outlets
      .filter((r) => normalizeTownId(r.town_id) === normalizedTownId)
      .map((r) => byOutlet.get(r.outlet_id))
      .filter((c): c is MerchantOutletCard => Boolean(c))
      .slice(0, 6);
  }, [
    activeTown.status,
    catalogUnavailable,
    isOnline,
    catalogCards,
    personalization.recent_outlets,
    normalizedTownId,
  ]);

  const recentLiveProducts = useMemo(() => {
    if (activeTown.status !== "active" || catalogUnavailable || !isOnline) return [];
    const byKey = new Map(catalogProducts.map((p) => [`${p.outlet_id}::${p.id}`, p]));
    return personalization.recent_products
      .filter((r) => normalizeTownId(r.town_id) === normalizedTownId)
      .map((r) => byKey.get(`${r.outlet_id}::${r.item_id}`))
      .filter((p): p is ProductWithOutlet => Boolean(p && p.is_available))
      .slice(0, 8);
  }, [
    activeTown.status,
    catalogUnavailable,
    isOnline,
    catalogProducts,
    personalization.recent_products,
    normalizedTownId,
  ]);

  const explorerSummary = useMemo(
    () =>
      computeExplorerSummary(personalization, activeTown.id, towns, 5, {
        authoritativeOnly: true,
      }),
    [personalization, activeTown.id, towns]
  );

  const isSignedIn = Boolean(authUser);
  const savedTotalCount =
    personalization.favourite_merchants.length + personalization.favourite_products.length;

  const handleClearInquiries = () => {
    clearGuestInquiries();
    setClearedInquiries(true);
    setTimeout(() => setClearedInquiries(false), 2500);
  };

  const handleClearHistory = () => {
    clearBrowsingHistory();
    setClearedHistory(true);
    setTimeout(() => setClearedHistory(false), 2500);
  };

  const handleClearPersonalization = () => {
    clearPersonalizationData();
    setClearConfirmOpen(false);
    setClearedPersonalization(true);
    setTimeout(() => setClearedPersonalization(false), 3000);
  };

  const handleCheckUpdates = async () => {
    setUpdateCheckNote(null);
    const result = await checkForUpdates();
    if (result === "update_found") {
      setUpdateCheckNote(t.pwa.updateReadyTitle);
    } else if (result === "up_to_date") {
      setUpdateCheckNote(t.pwa.upToDateNote);
    } else {
      setUpdateCheckNote(t.pwa.updateCheckUnavailable);
    }
  };

  const canTriggerInstallAction = !isStandalone && (canInstallNative || iosInfo.isIos);
  const p = t.personalization;
  const hasAnyRecentRaw =
    personalization.recent_outlets.length > 0 || personalization.recent_products.length > 0;
  const hasAnyPersonalization =
    personalization.favourite_merchants.length > 0 ||
    personalization.favourite_products.length > 0 ||
    hasAnyRecentRaw ||
    explorerSummary.passportStamps.length > 0;

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" />

      <div className="px-4 pt-4 space-y-4 pb-10">
        <div>
          <h1 className="text-xl font-extrabold text-[#003D2B]">{t.me.title}</h1>
          <p className="text-xs text-[#667085]">{t.me.subtitle}</p>
        </div>

        {/* 0. Customer Identity, Profile & Cloud Sync Status */}
        <AccountSyncSection />

        {/* 1. My Hi!Town Summary + Authenticated Town Passport OR Guest Explorer Preview */}
        <section
          id="town-passport"
          className="scroll-mt-20 rounded-3xl bg-[#003D2B] p-4 text-white shadow-[0_10px_28px_rgba(0,61,43,0.18)] space-y-4 relative overflow-hidden"
        >
          <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-[#FFC400]/15" />

          {isSignedIn ? (
            <>
              <div className="relative flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                      <Award className="h-3 w-3" />
                      {t.account.levelLabel(consumerProfile.explorer_level)} ·{" "}
                      {t.account.xpLabel(consumerProfile.explorer_xp)}
                    </span>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold text-[#E8F3EC]">
                      {t.account.levelNames[consumerProfile.explorer_level] || p.localExplorerTitle}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-base font-extrabold text-white">
                    {consumerProfile.display_name
                      ? `${consumerProfile.display_name} · ${p.myHiTownTitle}`
                      : p.myHiTownTitle}
                  </h2>
                  <p className="text-[11px] text-[#E8F3EC]/85">{p.myHiTownSubtitle}</p>
                </div>
                <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-white">
                  {pickLocalized(activeTown.name, locale)}
                </span>
              </div>

              {/* 3 Compact Non-Financial Discovery Counters (clickable quick-jumps) */}
              <div className="relative grid grid-cols-3 gap-2">
                <a
                  href="#saved"
                  className="rounded-2xl bg-white/10 p-2.5 text-center border border-white/10 hover:bg-white/15 transition-colors"
                >
                  <p className="text-lg font-extrabold text-[#FFC400]">
                    {explorerSummary.totalFavourites}
                  </p>
                  <p className="text-[10px] font-bold text-[#E8F3EC]">{p.savedCountLabel}</p>
                </a>
                <a
                  href="#recent"
                  className="rounded-2xl bg-white/10 p-2.5 text-center border border-white/10 hover:bg-white/15 transition-colors"
                >
                  <p className="text-lg font-extrabold text-white">
                    {explorerSummary.totalUniqueOutlets}
                  </p>
                  <p className="text-[10px] font-bold text-[#E8F3EC]">{p.outletsVisitedLabel}</p>
                </a>
                <a
                  href="#recent"
                  className="rounded-2xl bg-white/10 p-2.5 text-center border border-white/10 hover:bg-white/15 transition-colors"
                >
                  <p className="text-lg font-extrabold text-white">
                    {explorerSummary.totalUniqueItems}
                  </p>
                  <p className="text-[10px] font-bold text-[#E8F3EC]">{p.itemsExploredLabel}</p>
                </a>
              </div>

              {/* Active Town Explorer Progress */}
              <div className="relative rounded-2xl bg-white/10 p-3 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold">
                  <span className="text-[#FFC400]">
                    {pickLocalized(activeTown.name, locale)} · {t.home.explorerBadgeTitle}
                  </span>
                  <span>
                    {Math.min(explorerSummary.townGoalOutlets, explorerSummary.townVisitedOutlets)}/
                    {explorerSummary.townGoalOutlets}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[#FFC400] transition-all duration-500"
                    style={{ width: `${Math.max(8, explorerSummary.townProgressPct)}%` }}
                  />
                </div>
              </div>

              {/* Town Passport Stamps */}
              <div className="relative space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFC400] flex items-center gap-1.5">
                    <Compass className="h-3.5 w-3.5" />
                    {p.townPassportTitle}
                  </p>
                  <button
                    type="button"
                    aria-expanded={milestonesExpanded}
                    onClick={() => setMilestonesExpanded((prev) => !prev)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/15 border border-white/20 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-white/20 transition-colors"
                  >
                    <Sparkles className="h-3 w-3 text-[#FFC400]" />
                    <span>
                      {milestonesExpanded
                        ? p.hideMilestonesCta
                        : p.viewMilestonesCta(
                            explorerSummary.unlockedMilestones.length,
                            MILESTONE_ORDER.length
                          )}
                    </span>
                    {milestonesExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                {explorerSummary.passportStamps.length === 0 ? (
                  <p className="text-xs text-[#E8F3EC]/85 leading-relaxed">{p.townPassportEmpty}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {explorerSummary.passportStamps.map((stamp) => {
                      const townObj = stamp.town || resolveKnownTown(stamp.town_id, towns);
                      return (
                        <button
                          key={stamp.town_id}
                          type="button"
                          onClick={() => requestTownChange(stamp.town_id)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
                        >
                          <MapPin className="h-3 w-3 text-[#FFC400]" />
                          <span>{pickLocalized(townObj.name, locale)}</span>
                          <span className="text-[#E8F3EC]/80">
                            ({p.townPassportStats(stamp.visited_outlets_count, stamp.viewed_items_count)})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Verified Discovery Milestones */}
              {milestonesExpanded && (
                <div className="relative space-y-2 pt-2 border-t border-white/10">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#E8F3EC]">
                    {p.milestonesTitle}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {MILESTONE_ORDER.map((id) => {
                      const unlocked = explorerSummary.unlockedMilestones.includes(id);
                      const info = p.milestones[id];
                      return (
                        <div
                          key={id}
                          className={`rounded-2xl p-2.5 border text-left ${
                            unlocked
                              ? "bg-[#FFC400]/20 border-[#FFC400]/60 text-white"
                              : "bg-white/5 border-white/10 text-white/65"
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <Sparkles
                              className={`h-3.5 w-3.5 shrink-0 ${
                                unlocked ? "text-[#FFC400]" : "text-white/40"
                              }`}
                            />
                            <span className="text-[11px] font-extrabold truncate">{info.title}</span>
                          </div>
                          <p className="mt-1 text-[10px] leading-snug opacity-85">{info.description}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Guest Gamification Preview: zero fabricated XP, stamps, or unlocked milestones */
            <>
              <div className="relative flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    <Award className="h-3 w-3" />
                    {t.account.guestPreviewBadge}
                  </span>
                  <h2 className="mt-1.5 text-base font-extrabold text-white">
                    {t.account.guestPreviewTitle}
                  </h2>
                  <p className="mt-1 text-[11px] text-[#E8F3EC]/90 leading-relaxed">
                    {t.account.guestPreviewBody}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-white">
                  {pickLocalized(activeTown.name, locale)}
                </span>
              </div>

              <div className="relative flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/10 p-3 border border-white/10">
                <a
                  href="#saved"
                  className="inline-flex items-center gap-2 text-xs font-extrabold text-white hover:underline"
                >
                  <Heart className="h-4 w-4 text-[#FFC400]" />
                  <span>
                    {savedTotalCount} {p.savedCountLabel}
                  </span>
                </a>
                <a
                  href="#account"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#FFC400] px-3.5 py-2 text-xs font-extrabold text-[#003D2B] active:scale-95 transition-transform"
                >
                  <span>{t.account.guestPreviewCta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="relative space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFC400] flex items-center gap-1.5">
                    <Compass className="h-3.5 w-3.5" />
                    {p.townPassportTitle}
                  </p>
                  <button
                    type="button"
                    aria-expanded={milestonesExpanded}
                    onClick={() => setMilestonesExpanded((prev) => !prev)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/15 border border-white/20 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-white/20 transition-colors"
                  >
                    <Sparkles className="h-3 w-3 text-[#FFC400]" />
                    <span>{milestonesExpanded ? p.hideMilestonesCta : p.milestonesTitle}</span>
                    {milestonesExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[#E8F3EC]/80 leading-relaxed">
                  {t.account.guestPreviewMilestonesHint}
                </p>
              </div>

              {milestonesExpanded && (
                <div className="relative space-y-2 pt-2 border-t border-white/10">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {MILESTONE_ORDER.map((id) => {
                      const info = p.milestones[id];
                      return (
                        <div
                          key={id}
                          className="rounded-2xl p-2.5 border text-left bg-white/5 border-white/10 text-white/75"
                        >
                          <div className="flex items-center gap-1.5">
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-white/45" />
                            <span className="text-[11px] font-extrabold truncate">{info.title}</span>
                          </div>
                          <p className="mt-1 text-[10px] leading-snug opacity-80">{info.description}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* 2. Saved Merchants */}
        <section
          id="saved"
          className="scroll-mt-20 rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <Heart className="h-4 w-4 text-[#FF6500] fill-[#FF6500]" />
              {p.savedMerchantsTitle}
            </h2>
            <span className="rounded-full bg-[#FFF7E8] px-2.5 py-0.5 text-[11px] font-extrabold text-[#003D2B] border border-[#003D2B]/10">
              {resolvedMerchants.length}
            </span>
          </div>

          {catalogUnavailable && resolvedMerchants.length > 0 && (
            <p className="rounded-xl bg-[#FFF7E8] px-3 py-2 text-[11px] font-semibold text-[#003D2B] border border-[#FF6500]/20">
              {p.catalogUnavailableNote}
            </p>
          )}

          {loadingCatalog && resolvedMerchants.length > 0 ? (
            <p className="text-xs text-[#667085]">{t.states.initialLoading}</p>
          ) : resolvedMerchants.length === 0 ? (
            <p className="text-xs text-[#667085] leading-relaxed">{p.noSavedMerchants}</p>
          ) : (
            <div className="space-y-2">
              {resolvedMerchants.map((item) => {
                const { entry } = item;
                if (item.status === "available") {
                  const { merchant, outlet } = item.card;
                  return (
                    <div
                      key={`${entry.merchant_id}::${entry.outlet_id}`}
                      className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#FFF7E8]/70 border border-[#003D2B]/10 p-2.5"
                    >
                      <Link
                        href={`/m/${merchant.id}?outlet=${outlet.id}`}
                        className="flex items-center gap-2.5 min-w-0 flex-1"
                      >
                        <img
                          src={merchant.cover_image_url}
                          alt={merchant.merchant_name}
                          width={44}
                          height={44}
                          className="h-11 w-11 shrink-0 rounded-xl object-cover bg-[#E8F3EC]"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#003D2B] truncate">
                            {merchant.merchant_name}
                          </p>
                          <p className="text-[11px] text-[#667085] truncate">
                            {hasDistinctOutletName(merchant.merchant_name, outlet.outlet_name)
                              ? `${outlet.outlet_name} · `
                              : ""}
                            {outlet.is_open ? t.common.open : t.common.closed}
                          </p>
                        </div>
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavouriteMerchant({
                            merchantId: entry.merchant_id,
                            outletId: entry.outlet_id,
                            townId: entry.town_id,
                          })
                        }
                        aria-label={p.unsaveMerchantAria(merchant.merchant_name)}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/10 text-[#667085] hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                }

                const otherTownObj = resolveKnownTown(entry.town_id, towns);
                const label = entry.label_hint || entry.merchant_id;

                return (
                  <div
                    key={`${entry.merchant_id}::${entry.outlet_id}`}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-gray-50 border border-[#003D2B]/10 p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#202520] truncate">{label}</p>
                      <p className="mt-0.5 text-[11px] text-[#667085]">
                        {item.status === "other_town"
                          ? p.otherTownBadge(pickLocalized(otherTownObj.name, locale))
                          : p.removedListingNote}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === "other_town" && (
                        <button
                          type="button"
                          onClick={() => requestTownChange(entry.town_id)}
                          className="rounded-xl bg-[#003D2B] px-2.5 py-1.5 text-[10px] font-extrabold text-white"
                        >
                          {p.switchToViewCta}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavouriteMerchant({
                            merchantId: entry.merchant_id,
                            outletId: entry.outlet_id,
                            townId: entry.town_id,
                          })
                        }
                        className="rounded-xl bg-white border border-[#003D2B]/12 px-2.5 py-1.5 text-[10px] font-bold text-[#667085]"
                      >
                        {p.removeCta}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Saved Products */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#FF6500]" />
              {p.savedProductsTitle}
            </h2>
            <span className="rounded-full bg-[#FFF7E8] px-2.5 py-0.5 text-[11px] font-extrabold text-[#003D2B] border border-[#003D2B]/10">
              {resolvedProducts.length}
            </span>
          </div>

          {loadingCatalog && resolvedProducts.length > 0 ? (
            <p className="text-xs text-[#667085]">{t.states.initialLoading}</p>
          ) : resolvedProducts.length === 0 ? (
            <p className="text-xs text-[#667085] leading-relaxed">{p.noSavedProducts}</p>
          ) : (
            <div className="space-y-2">
              {resolvedProducts.map((item) => {
                const { entry } = item;
                if (item.status === "available") {
                  const prod = item.product;
                  return (
                    <div
                      key={`${entry.outlet_id}::${entry.item_id}`}
                      className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#FFF7E8]/70 border border-[#003D2B]/10 p-2.5"
                    >
                      <Link
                        href={`/m/${prod.merchant_id}?outlet=${prod.outlet_id}`}
                        className="flex items-center gap-2.5 min-w-0 flex-1"
                      >
                        <img
                          src={prod.image_url}
                          alt={pickLocalized(prod.name, locale)}
                          width={44}
                          height={44}
                          className="h-11 w-11 shrink-0 rounded-xl object-cover bg-[#E8F3EC]"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#003D2B] truncate">
                            {pickLocalized(prod.name, locale)}
                          </p>
                          <p className="text-[11px] font-bold text-[#FF6500]">
                            {formatMYR(prod.price_sen)} ·{" "}
                            <span className="font-semibold text-[#667085]">
                              {prod.merchant_name}
                            </span>
                          </p>
                        </div>
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavouriteProduct({
                            itemId: entry.item_id,
                            merchantId: entry.merchant_id,
                            outletId: entry.outlet_id,
                            townId: entry.town_id,
                          })
                        }
                        aria-label={p.unsaveProductAria(pickLocalized(prod.name, locale))}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/10 text-[#667085] hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                }

                const otherTownObj = resolveKnownTown(entry.town_id, towns);
                const label =
                  item.status === "unavailable" && item.product
                    ? pickLocalized(item.product.name, locale)
                    : entry.label_hint || entry.item_id;

                return (
                  <div
                    key={`${entry.outlet_id}::${entry.item_id}`}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-gray-50 border border-[#003D2B]/10 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-extrabold text-[#202520] truncate">{label}</p>
                        {item.status === "unavailable" && (
                          <span className="shrink-0 rounded-full bg-gray-200 px-2 py-0.5 text-[9px] font-extrabold text-[#667085]">
                            {p.unavailableBadge}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#667085]">
                        {item.status === "other_town"
                          ? p.otherTownBadge(pickLocalized(otherTownObj.name, locale))
                          : item.reason === "sold_out"
                          ? p.soldOutNote
                          : p.removedListingNote}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === "other_town" && (
                        <button
                          type="button"
                          onClick={() => requestTownChange(entry.town_id)}
                          className="rounded-xl bg-[#003D2B] px-2.5 py-1.5 text-[10px] font-extrabold text-white"
                        >
                          {p.switchToViewCta}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavouriteProduct({
                            itemId: entry.item_id,
                            merchantId: entry.merchant_id,
                            outletId: entry.outlet_id,
                            townId: entry.town_id,
                          })
                        }
                        className="rounded-xl bg-white border border-[#003D2B]/12 px-2.5 py-1.5 text-[10px] font-bold text-[#667085]"
                      >
                        {p.removeCta}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. Recently Viewed History */}
        <section
          id="recent"
          className="scroll-mt-20 rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <History className="h-4 w-4 text-[#003D2B]" />
              {p.recentlyViewedHubTitle}
            </h2>
            {hasAnyRecentRaw && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-[11px] font-extrabold text-[#FF6500] hover:underline"
              >
                {p.clearBrowsingHistoryCta}
              </button>
            )}
          </div>

          {clearedHistory && (
            <p className="text-xs font-bold text-[#003D2B]">{p.clearBrowsingHistoryDone}</p>
          )}

          {recentLiveMerchants.length === 0 && recentLiveProducts.length === 0 ? (
            <p className="text-xs text-[#667085] leading-relaxed">{p.noRecentlyViewed}</p>
          ) : (
            <div className="space-y-2">
              {recentLiveMerchants.map((card) => (
                <Link
                  key={`r-m-${card.outlet.id}`}
                  href={`/m/${card.merchant.id}?outlet=${card.outlet.id}`}
                  className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#FFF7E8]/60 border border-[#003D2B]/10 p-2.5 hover:bg-[#FFF7E8]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={card.merchant.cover_image_url}
                      alt={card.merchant.merchant_name}
                      width={40}
                      height={40}
                      className="h-10 w-10 shrink-0 rounded-xl object-cover bg-[#E8F3EC]"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#003D2B] truncate">
                        {card.merchant.merchant_name}
                      </p>
                      {hasDistinctOutletName(card.merchant.merchant_name, card.outlet.outlet_name) && (
                        <p className="text-[11px] text-[#667085] truncate">
                          {card.outlet.outlet_name}
                        </p>
                      )}
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#FF6500] shrink-0" />
                </Link>
              ))}
              {recentLiveProducts.map((prod) => (
                <Link
                  key={`r-p-${prod.outlet_id}-${prod.id}`}
                  href={`/m/${prod.merchant_id}?outlet=${prod.outlet_id}`}
                  className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#FFF7E8]/60 border border-[#003D2B]/10 p-2.5 hover:bg-[#FFF7E8]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={prod.image_url}
                      alt={pickLocalized(prod.name, locale)}
                      width={40}
                      height={40}
                      className="h-10 w-10 shrink-0 rounded-xl object-cover bg-[#E8F3EC]"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#003D2B] truncate">
                        {pickLocalized(prod.name, locale)}
                      </p>
                      <p className="text-[11px] text-[#667085] truncate">
                        {formatMYR(prod.price_sen)} · {prod.merchant_name}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#FF6500] shrink-0" />
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 5. My Requests (Existing Inquiry Tracking Preserved Intact) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[#FF6500]" />
              {p.myRequestsHubTitle}
            </h2>
            <Link
              href="/requests"
              className="inline-flex items-center gap-1 text-xs font-extrabold text-[#FF6500] hover:underline"
            >
              {p.openRequestsCta}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <p className="text-xs text-[#667085] leading-relaxed">{t.me.guestSessionDesc}</p>
          <div className="flex items-center justify-between rounded-2xl bg-[#FFF7E8] px-3.5 py-2.5">
            <span className="text-xs font-bold text-[#003D2B]">
              {t.me.savedRequestsCount(guestInquiries.length)}
            </span>
          </div>
          {guestInquiries.length > 0 && (
            <button
              type="button"
              onClick={handleClearInquiries}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-2.5 text-xs font-extrabold text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.me.clearHistoryCta}
            </button>
          )}
          {clearedInquiries && (
            <p className="text-xs font-bold text-[#003D2B] text-center">{t.me.clearHistoryDone}</p>
          )}
        </section>

        {/* 6. Nationwide Town Preference */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#FF6500]" />
              {t.me.townPrefTitle}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                activeTown.status === "active"
                  ? "bg-[#FFC400] text-[#003D2B]"
                  : activeTown.status === "suspended"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-[#E8F3EC] text-[#003D2B]"
              }`}
            >
              {activeTown.status === "active"
                ? t.nationwide.activeBadge
                : activeTown.status === "suspended"
                ? t.nationwide.suspendedBadge
                : t.nationwide.comingSoonBadge}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3.5">
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[#003D2B] truncate">
                {pickLocalized(activeTown.name, locale)}
              </p>
              <p className="text-xs font-semibold text-[#667085]">{activeTown.state}</p>
            </div>
            <button
              type="button"
              onClick={openTownPicker}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white active:scale-95 transition-transform"
            >
              <MapPin className="h-3.5 w-3.5 text-[#FFC400]" />
              {t.nationwide.changeTownCta}
            </button>
          </div>

          {recentTowns.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
                {t.nationwide.recentTownsTitle}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recentTowns.map((town) => {
                  const selected = normalizeTownId(town.id) === normalizedTownId;
                  return (
                    <button
                      key={town.id}
                      type="button"
                      onClick={() => requestTownChange(town.id)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold border transition-all ${
                        selected
                          ? "bg-[#FF6500] text-white border-[#FF6500]"
                          : "bg-white text-[#003D2B] border-[#003D2B]/12"
                      }`}
                    >
                      <span>{pickLocalized(town.name, locale)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 7. Language Preferences (compact single-row segmented selector) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-2.5">
          <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#003D2B]" />
            {t.me.languageTitle}
          </h2>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t.me.languageTitle}>
            {LOCALE_OPTIONS.map((opt) => {
              const active = locale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLocale(opt.id)}
                  className={`flex min-h-[44px] flex-col items-center justify-center rounded-2xl px-2 py-2 border text-center transition-all ${
                    active
                      ? "bg-[#003D2B] text-white border-[#003D2B] shadow-xs"
                      : "bg-[#FFF7E8]/60 text-[#003D2B] border-[#003D2B]/10 hover:border-[#003D2B]/30"
                  }`}
                >
                  <span className="text-xs font-extrabold">{opt.shortLabel}</span>
                  <span
                    className={`text-[10px] font-semibold truncate max-w-full ${
                      active ? "text-[#E8F3EC]" : "text-[#667085]"
                    }`}
                  >
                    {opt.title}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 8. App Experience Hub (Install Hi!Town, Connection & Version, Notifications Status) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#FF6500]" />
              {t.pwa.meAppExperienceTitle}
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                isOnline ? "bg-[#E8F3EC] text-[#003D2B]" : "bg-[#FFC400]/40 text-[#003D2B]"
              }`}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3 text-[#FF6500]" />}
              {isOnline ? t.pwa.statusOnline : t.pwa.statusOffline}
            </span>
          </div>

          <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3.5 space-y-2.5">
            <div className="flex items-center gap-3">
              <img
                src="/icons/icon-192x192.png"
                alt="Hi!Town"
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-xl border border-[#003D2B]/10 object-cover"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#003D2B]">{t.pwa.installTitle}</p>
                  {isStandalone && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#003D2B] px-2 py-0.5 text-[10px] font-extrabold text-[#FFC400]">
                      <CheckCircle2 className="h-3 w-3" />
                      {t.pwa.installedBadge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                  {isStandalone ? t.pwa.installedDesc : t.pwa.meInstallDesc}
                </p>
              </div>
            </div>

            {!isStandalone &&
              (canTriggerInstallAction ? (
                <button
                  type="button"
                  onClick={() => void triggerInstall()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                >
                  <Download className="h-4 w-4" />
                  <span>{t.pwa.installCta}</span>
                </button>
              ) : (
                <p className="rounded-xl bg-white px-3 py-2 text-[11px] font-semibold text-[#003D2B]/85 border border-[#003D2B]/8 leading-relaxed">
                  {t.pwa.meInstallBrowserHint}
                </p>
              ))}
          </div>

          <div className="rounded-2xl bg-[#E8F3EC]/55 border border-[#003D2B]/10 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-[#003D2B]">{t.pwa.versionTitle}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#667085]">
                  v{appVersion} · {swVersion}
                </p>
              </div>
              {updateAvailable ? (
                <button
                  type="button"
                  onClick={applyAppUpdate}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-extrabold btn-tactile-orange"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t.pwa.updateNowCta}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingUpdates || !isOnline}
                  onClick={() => void handleCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2 text-[11px] font-extrabold text-[#003D2B] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#FF6500] ${checkingUpdates ? "animate-spin" : ""}`} />
                  {t.pwa.checkUpdateCta}
                </button>
              )}
            </div>
            {updateCheckNote && (
              <p className="text-[11px] font-bold text-[#003D2B]">{updateCheckNote}</p>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-[#003D2B]/10 p-3.5 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF7E8] text-[#003D2B] border border-[#003D2B]/10">
                <Bell className="h-4 w-4 text-[#FF6500]" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#003D2B]">
                    {t.account.notifPrefsTitle}
                  </p>
                  <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    {t.common.comingSoon}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#667085] leading-relaxed">
                  {t.account.notifPrefsSubtitle}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-[#003D2B]/8">
              {(
                [
                  { key: "inquiry_updates", label: t.account.notifInquiryUpdates },
                  { key: "local_deals", label: t.account.notifLocalDeals },
                  { key: "town_launches", label: t.account.notifTownLaunches },
                ] as const
              ).map((item) => {
                const checked = consumerProfile.notification_preferences[item.key];
                return (
                  <label
                    key={item.key}
                    htmlFor={`notif-pref-${item.key}`}
                    className="flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2 py-1 hover:bg-[#FFF7E8]/60 cursor-pointer"
                  >
                    <span className="text-xs font-bold text-[#202520]">{item.label}</span>
                    <input
                      id={`notif-pref-${item.key}`}
                      name={`notif_${item.key}`}
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updateConsumerProfile({
                          notificationPreferences: { [item.key]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 accent-[#FF6500] rounded"
                    />
                  </label>
                );
              })}
              <p className="pt-1 text-[10px] font-semibold text-[#667085]">
                {t.account.notifPushInactiveNote}
              </p>
            </div>
          </div>
        </section>

        {/* 9. Become a Merchant */}
        <section className="rounded-3xl bg-white p-4 border border-[#FF6500]/25 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500] border border-[#FF6500]/20">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <span className="inline-block rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                  {t.merchant.meCardBadge}
                </span>
                <h2 className="mt-0.5 text-sm font-extrabold text-[#003D2B]">
                  {t.merchant.meCardTitle}
                </h2>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#667085] leading-relaxed">{t.merchant.meCardDesc}</p>
          <Link
            href={buildBecomeMerchantHref(activeTown.id, activeTown.state_slug, towns)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold btn-tactile-orange"
          >
            <span>{t.merchant.meCardCta}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* 10. Privacy Settings & PDPA (Local Personalization Reset Preserving Guest Inquiries) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#003D2B]" />
              {p.privacySettingsTitle}
            </h2>
            <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
              {PRIVACY_NOTICE_VERSION}
            </span>
          </div>

          <p className="text-xs text-[#667085] leading-relaxed">{p.localOnlyPrivacyNote}</p>
          <p className="text-xs text-[#667085] leading-relaxed">{t.me.privacyBody}</p>

          <div className="rounded-2xl bg-[#E8F3EC]/60 border border-[#003D2B]/10 p-3 space-y-2.5">
            <p className="text-[11px] font-semibold text-[#003D2B] leading-relaxed">
              {p.inquiriesPreservedNote}
            </p>
            {!clearConfirmOpen ? (
              <button
                type="button"
                disabled={!hasAnyPersonalization}
                onClick={() => setClearConfirmOpen(true)}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl border border-[#003D2B]/15 bg-white py-2.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] disabled:opacity-45 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#FF6500]" />
                {p.clearPersonalizationCta}
              </button>
            ) : (
              <div className="rounded-2xl bg-white border border-[#FF6500]/30 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-[#003D2B]">
                  {p.clearPersonalizationConfirmTitle}
                </p>
                <p className="text-[11px] text-[#667085] leading-relaxed">
                  {p.clearPersonalizationConfirmBody}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setClearConfirmOpen(false)}
                    className="flex-1 min-h-[40px] rounded-xl border border-[#003D2B]/15 bg-[#FFF7E8] px-3 py-2 text-xs font-extrabold text-[#003D2B]"
                  >
                    {p.clearPersonalizationCancelCta}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearPersonalization}
                    className="flex-1 min-h-[40px] rounded-xl bg-red-600 px-3 py-2 text-xs font-extrabold text-white"
                  >
                    {p.clearPersonalizationConfirmCta}
                  </button>
                </div>
              </div>
            )}
            {clearedPersonalization && (
              <p className="text-xs font-bold text-[#003D2B] text-center">
                {p.clearPersonalizationDone}
              </p>
            )}
          </div>
        </section>

        {/* About Hi!Town */}
        <section className="rounded-3xl bg-[#003D2B] p-5 text-white space-y-2.5">
          <img
            src="/images/logo.png"
            alt="Hi!Town"
            width={96}
            height={32}
            className="h-8 w-auto rounded-xl bg-[#FFF7E8] px-2.5 py-1 object-contain"
          />
          <h2 className="text-sm font-extrabold flex items-center gap-1.5">
            <Heart className="h-4 w-4 text-[#FFC400]" />
            {t.me.aboutTitle}
          </h2>
          <p className="text-xs text-[#E8F3EC] leading-relaxed">{t.me.aboutBody}</p>
        </section>
      </div>
    </div>
  );
}
