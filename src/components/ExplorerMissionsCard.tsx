"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Globe,
  Heart,
  LayoutGrid,
  Lock,
  MapPin,
  Sparkles,
  Store,
  Target,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  computeExplorerLevelProgress,
  DEFAULT_GAMIFICATION_CONFIG_V1,
  pickGamificationText,
  type GamificationMissionState,
} from "@/lib/gamification";
import { pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
import type { ExplorerSummary } from "@/lib/personalization";
import type { Town } from "@/types/hitown";

function GameIcon({ iconKey, className }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case "store":
      return <Store className={className} />;
    case "heart":
      return <Heart className={className} />;
    case "compass":
      return <Compass className={className} />;
    case "grid":
      return <LayoutGrid className={className} />;
    case "map_pin":
      return <MapPin className={className} />;
    case "globe":
      return <Globe className={className} />;
    case "award":
      return <Award className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

interface ExplorerMissionsCardProps {
  variant: "home" | "me";
  activeTown: Town;
  towns: Town[];
  explorerSummary: ExplorerSummary;
  onSelectTown?: (townId: string) => void;
}

/**
 * Playful, server-authoritative Explorer Progression, Discovery Missions,
 * Earned/Upcoming Achievements, and Town Passport hub for registered customers.
 * (Guests never render this component—they see only the non-fabricated Explorer Preview.)
 */
export function ExplorerMissionsCard({
  variant,
  activeTown,
  towns,
  explorerSummary,
  onSelectTown,
}: ExplorerMissionsCardProps) {
  const { locale, t, consumerProfile, gamification, recentXpGain } = useApp();
  const [achievementsExpanded, setAchievementsExpanded] = useState(variant === "me");
  const [missionsExpanded, setMissionsExpanded] = useState(true);

  const g = t.gamification;
  const p = t.personalization;
  const activeTownName = pickLocalized(activeTown.name, locale);

  // Strictly use backend-authoritative progression; before first cloud fetch finishes,
  // derive level framing safely from synced consumerProfile.explorer_xp.
  const progression =
    gamification?.progression ??
    computeExplorerLevelProgress(
      consumerProfile.explorer_xp,
      DEFAULT_GAMIFICATION_CONFIG_V1.levels
    );
  const currentTitle = pickGamificationText(progression.current_title, locale);
  const nextTitle = progression.next_level_title
    ? pickGamificationText(progression.next_level_title, locale)
    : null;

  const missions: GamificationMissionState[] = gamification?.missions ?? [];
  const activeMissions = missions.filter((m) => !m.completed);
  const completedMissions = missions.filter((m) => m.completed);
  const earnedAchievements = gamification?.achievements.earned ?? [];
  const upcomingAchievements = gamification?.achievements.upcoming ?? [];

  if (variant === "home") {
    const previewMissions = [...activeMissions, ...completedMissions].slice(0, 2);
    return (
      <section className="rounded-3xl bg-[#003D2B] p-4 text-white shadow-[0_10px_28px_rgba(0,61,43,0.18)] space-y-3.5 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#FFC400]/15" />

        {/* Level, XP & Animated Progress Bar */}
        <Link href="/me#town-passport" className="relative block group">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFC400] text-[#003D2B] shadow-xs ${
                recentXpGain ? "celebrate-pulse" : ""
              }`}
            >
              <Award className="h-6 w-6" strokeWidth={2.5} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    {t.account.levelLabel(progression.current_level)}
                  </span>
                  <span className="text-xs font-extrabold text-white truncate">
                    {currentTitle}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {recentXpGain !== null && recentXpGain > 0 && (
                    <span className="xp-pop-badge rounded-full bg-[#FF6500] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                      {g.xpGainLabel(recentXpGain)}
                    </span>
                  )}
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#FFC400]">
                    {t.account.xpLabel(progression.current_xp)}
                  </span>
                </div>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#E8F3EC]/90">
                <span className="truncate">
                  {progression.is_max_level || !progression.next_level || !nextTitle
                    ? g.maxLevelBadge
                    : g.nextLevelLabel(progression.next_level, nextTitle)}
                </span>
                {!progression.is_max_level && (
                  <span className="shrink-0 font-bold text-[#FFC400]">
                    {g.xpToNextLabel(progression.xp_to_next_level)}
                  </span>
                )}
              </div>

              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="progress-bar-fill h-full rounded-full bg-[#FFC400]"
                  style={{ width: `${Math.max(6, progression.progress_pct)}%` }}
                />
              </div>
            </div>
          </div>
        </Link>

        {/* Compact Discovery Missions Preview (top 2 eligible missions) */}
        {previewMissions.length > 0 && (
          <div className="relative space-y-2 pt-2.5 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFC400] flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5" />
                {g.missionsTitle}
              </p>
              <Link
                href="/me#missions"
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#E8F3EC] hover:text-[#FFC400] transition-colors"
              >
                <span>{g.missionsCompletedCount(completedMissions.length, missions.length)}</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <div className="space-y-1.5">
              {previewMissions.map((mission) => (
                <Link
                  key={mission.id}
                  href={mission.action_route}
                  className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 border transition-colors ${
                    mission.completed
                      ? "bg-[#FFC400]/15 border-[#FFC400]/45"
                      : "bg-white/10 border-white/10 hover:bg-white/15"
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      mission.completed
                        ? "bg-[#FFC400] text-[#003D2B]"
                        : "bg-white/15 text-[#FFC400]"
                    }`}
                  >
                    {mission.completed ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <GameIcon iconKey={mission.icon_key} className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-white truncate">
                        {pickGamificationText(mission.title, locale)}
                      </p>
                      <span className="shrink-0 rounded-full bg-[#FF6500]/90 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        {g.xpGainLabel(mission.xp_reward)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                        <div
                          className="progress-bar-fill h-full rounded-full bg-[#FFC400]"
                          style={{ width: `${Math.max(mission.progress_value > 0 ? 12 : 0, mission.progress_pct)}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-[#E8F3EC] shrink-0">
                        {mission.progress_value}/{mission.target_value}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  // Full `Me` hub view: Explorer Progression + Discovery Missions + Earned/Upcoming Achievements + Town Passport
  return (
    <div className="space-y-4">
      {/* 1A. Explorer Level, XP Progress Bar & Town Passport */}
      <section
        id="town-passport"
        className="scroll-mt-20 rounded-3xl bg-[#003D2B] p-4 text-white shadow-[0_10px_28px_rgba(0,61,43,0.18)] space-y-4 relative overflow-hidden"
      >
        <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-[#FFC400]/15" />

        <div className="relative flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B] ${
                  recentXpGain ? "celebrate-pulse" : ""
                }`}
              >
                <Award className="h-3 w-3" />
                {t.account.levelLabel(progression.current_level)} ·{" "}
                {t.account.xpLabel(progression.current_xp)}
              </span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold text-[#E8F3EC]">
                {currentTitle}
              </span>
              {recentXpGain !== null && recentXpGain > 0 && (
                <span className="xp-pop-badge rounded-full bg-[#FF6500] px-2 py-0.5 text-[10px] font-extrabold text-white">
                  {g.xpGainLabel(recentXpGain)}
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-base font-extrabold text-white">
              {consumerProfile.display_name
                ? `${consumerProfile.display_name} · ${p.myHiTownTitle}`
                : p.myHiTownTitle}
            </h2>
            <p className="text-[11px] text-[#E8F3EC]/85">{p.myHiTownSubtitle}</p>
          </div>
          <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-white">
            {activeTownName}
          </span>
        </div>

        {/* Authoritative Level Progress Bar */}
        <div className="relative rounded-2xl bg-white/10 p-3 border border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-extrabold">
            <span className="text-[#FFC400]">
              {progression.is_max_level || !progression.next_level || !nextTitle
                ? g.maxLevelBadge
                : g.nextLevelLabel(progression.next_level, nextTitle)}
            </span>
            <span className="text-[11px] text-[#E8F3EC]">
              {progression.is_max_level
                ? t.account.xpLabel(progression.current_xp)
                : g.xpToNextLabel(progression.xp_to_next_level)}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="progress-bar-fill h-full rounded-full bg-[#FFC400]"
              style={{ width: `${Math.max(6, progression.progress_pct)}%` }}
            />
          </div>
          {!progression.is_max_level && progression.next_level_min_xp !== null && (
            <div className="flex items-center justify-between text-[10px] font-semibold text-[#E8F3EC]/80">
              <span>{t.account.xpLabel(progression.current_xp)}</span>
              <span>{t.account.xpLabel(progression.next_level_min_xp)}</span>
            </div>
          )}
        </div>

        {/* 3 Compact Non-Financial Discovery Counters */}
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

        {/* Town Passport Stamps Collection */}
        <div className="relative space-y-2 pt-1 border-t border-white/10">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFC400] flex items-center gap-1.5">
            <Compass className="h-3.5 w-3.5" />
            {p.townPassportTitle}
          </p>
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
                    onClick={() => onSelectTown?.(stamp.town_id)}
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

        <p className="relative text-[10px] font-medium text-[#E8F3EC]/70 leading-relaxed">
          {g.nonFinancialFootnote}
        </p>
      </section>

      {/* 1B. Configurable Discovery Missions Section */}
      <section
        id="missions"
        className="scroll-mt-20 rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
              <Target className="h-4 w-4 text-[#FF6500]" />
              {g.missionsTitle}
            </h2>
            <p className="mt-0.5 text-[11px] text-[#667085] leading-snug">
              {g.missionsSubtitle}
            </p>
          </div>
          <button
            type="button"
            aria-expanded={missionsExpanded}
            onClick={() => setMissionsExpanded((prev) => !prev)}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]"
          >
            <span>{g.missionsCompletedCount(completedMissions.length, missions.length)}</span>
            {missionsExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {missionsExpanded && (
          <div className="space-y-2">
            {missions.length === 0 ? (
              <p className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 px-3 py-2.5 text-xs text-[#667085]">
                {g.noEligibleMissionsNote}
              </p>
            ) : (
              missions.map((mission) => (
                <div
                  key={mission.id}
                  className={`rounded-2xl p-3 border transition-colors ${
                    mission.completed
                      ? "bg-[#E8F3EC]/75 border-[#003D2B]/20"
                      : "bg-[#FFF7E8]/70 border-[#FF6500]/15"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        mission.completed
                          ? "bg-[#003D2B] text-[#FFC400]"
                          : "bg-[#FF6500]/12 text-[#FF6500]"
                      }`}
                    >
                      {mission.completed ? (
                        <CheckCircle2 className="h-4.5 w-4.5" />
                      ) : (
                        <GameIcon iconKey={mission.icon_key} className="h-4.5 w-4.5" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-extrabold text-[#003D2B] leading-snug">
                          {pickGamificationText(mission.title, locale)}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            mission.completed
                              ? "bg-[#003D2B] text-[#FFC400]"
                              : "bg-[#FF6500] text-white"
                          }`}
                        >
                          {mission.completed
                            ? `${g.missionCompletedBadge} · ${g.xpGainLabel(
                                mission.xp_awarded || mission.xp_reward
                              )}`
                            : g.xpGainLabel(mission.xp_reward)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#667085] leading-snug">
                        {pickGamificationText(mission.description, locale)}
                      </p>

                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#003D2B]/10">
                          <div
                            className={`progress-bar-fill h-full rounded-full ${
                              mission.completed ? "bg-[#003D2B]" : "bg-[#FF6500]"
                            }`}
                            style={{
                              width: `${Math.max(
                                mission.progress_value > 0 ? 10 : 0,
                                mission.progress_pct
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="text-[11px] font-extrabold text-[#003D2B] shrink-0">
                          {mission.progress_value}/{mission.target_value}
                        </span>
                        {!mission.completed && (
                          <Link
                            href={mission.action_route}
                            className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg bg-[#003D2B] px-2.5 py-1 text-[10px] font-extrabold text-white active:scale-95 transition-transform"
                          >
                            <span>{g.missionActionCta}</span>
                            <ArrowRight className="h-3 w-3 text-[#FFC400]" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* 1C. Earned & Upcoming Achievements */}
      <section
        id="achievements"
        className="scroll-mt-20 rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
            <Award className="h-4 w-4 text-[#FF6500]" />
            {p.milestonesTitle}
          </h2>
          <button
            type="button"
            aria-expanded={achievementsExpanded}
            onClick={() => setAchievementsExpanded((prev) => !prev)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#FFF7E8] border border-[#003D2B]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]"
          >
            <span>
              {earnedAchievements.length}/{earnedAchievements.length + upcomingAchievements.length}
            </span>
            {achievementsExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {achievementsExpanded && (
          <div className="space-y-3">
            {/* Earned Achievements */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                {g.earnedAchievementsTitle} ({earnedAchievements.length})
              </p>
              {earnedAchievements.length === 0 ? (
                <p className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 px-3 py-2 text-xs text-[#667085]">
                  {g.noEarnedAchievementsYet}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {earnedAchievements.map((ach) => (
                    <div
                      key={ach.id}
                      className="rounded-2xl p-2.5 border bg-[#FFF7E8] border-[#FFC400] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#FFC400] text-[#003D2B]">
                          <GameIcon iconKey={ach.icon_key} className="h-3.5 w-3.5" />
                        </span>
                        <span className="rounded-full bg-[#003D2B] px-1.5 py-0.5 text-[9px] font-extrabold text-[#FFC400]">
                          {g.xpGainLabel(ach.xp_awarded || ach.xp_reward)}
                        </span>
                      </div>
                      <p className="text-[11px] font-extrabold text-[#003D2B] leading-tight">
                        {pickGamificationText(ach.title, locale)}
                      </p>
                      <p className="text-[10px] text-[#667085] leading-snug">
                        {pickGamificationText(ach.description, locale)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming (Locked) Achievements */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                {g.upcomingAchievementsTitle} ({upcomingAchievements.length})
              </p>
              {upcomingAchievements.length === 0 ? (
                <p className="rounded-2xl bg-[#E8F3EC] px-3 py-2 text-xs font-bold text-[#003D2B]">
                  {g.allAchievementsUnlocked}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {upcomingAchievements.map((ach) => {
                    const pct = Math.min(
                      100,
                      Math.round((ach.progress_value / Math.max(1, ach.target)) * 100)
                    );
                    return (
                      <div
                        key={ach.id}
                        className="rounded-2xl p-2.5 border bg-[#F8FAFC] border-[#003D2B]/10 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#003D2B]/10 text-[#667085]">
                            <Lock className="h-3 w-3" />
                          </span>
                          <span className="rounded-full bg-[#E8F3EC] px-1.5 py-0.5 text-[9px] font-extrabold text-[#003D2B]">
                            {g.xpGainLabel(ach.xp_reward)}
                          </span>
                        </div>
                        <p className="text-[11px] font-extrabold text-[#202520] leading-tight">
                          {pickGamificationText(ach.title, locale)}
                        </p>
                        <p className="text-[10px] text-[#667085] leading-snug">
                          {pickGamificationText(ach.description, locale)}
                        </p>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#003D2B]/10">
                            <div
                              className="progress-bar-fill h-full rounded-full bg-[#FF6500]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-bold text-[#667085]">
                            {ach.progress_value}/{ach.target}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
