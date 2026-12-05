import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeFloatingLauncherState,
  computeVoiceGlowMetrics,
  isFloatingAiEligiblePath,
  isNearConversationBottom,
  shouldSubmitComposerOnKeyDown,
} from "@/lib/ai/floating-ui";
import { AI_FLOATING_CHAT_COPY } from "@/lib/i18n";

describe("HT-AI08 — Floating Mobile-First Ask Hi!Town AI Assistant", () => {
  it("enforces route eligibility: shown on customer pages, hidden on /admin*, /auth*, /request/*, /offline, password recovery, and guest /me auth screen", () => {
    // Eligible customer routes
    for (const p of [
      "/",
      "/explore",
      "/deals",
      "/events",
      "/events/evt_01",
      "/m/m_01",
      "/requests",
      "/requests/req_01",
      "/become-a-merchant",
    ]) {
      assert.equal(
        isFloatingAiEligiblePath(p, { isRegisteredUser: false }),
        true,
        `Expected ${p} to be eligible`
      );
      assert.equal(
        isFloatingAiEligiblePath(p, { isRegisteredUser: true }),
        true,
        `Expected ${p} to be eligible for signed-in users`
      );
    }

    // `/me` hides launcher for guest auth screen, shows for signed-in users
    assert.equal(isFloatingAiEligiblePath("/me", { isRegisteredUser: false }), false);
    assert.equal(isFloatingAiEligiblePath("/me", { isRegisteredUser: true }), true);

    // Strictly excluded routes (admin, auth, checkout inquiry form, offline)
    for (const excluded of [
      "/admin",
      "/admin/ai",
      "/admin/anything",
      "/auth",
      "/auth/callback",
      "/request/new",
      "/request/draft",
      "/offline",
      "",
      null,
      undefined,
    ]) {
      assert.equal(
        isFloatingAiEligiblePath(excluded, { isRegisteredUser: true }),
        false,
        `Expected ${String(excluded)} to be excluded`
      );
    }

    // Password recovery hides launcher even on eligible routes
    assert.equal(
      isFloatingAiEligiblePath("/", { isRegisteredUser: true, isPasswordRecovery: true }),
      false
    );
  });

  it("handles desktop Enter vs Shift+Enter and strictly guards Chinese/CJK IME composition (isComposing / keyCode 229)", () => {
    // Desktop Enter submits
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "Enter", shiftKey: false, isMobileViewport: false }),
      true
    );
    // Desktop Shift+Enter inserts newline
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "Enter", shiftKey: true, isMobileViewport: false }),
      false
    );
    // Modifier combos do not submit
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "Enter", ctrlKey: true, isMobileViewport: false }),
      false
    );
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "Enter", metaKey: true, isMobileViewport: false }),
      false
    );
    // Chinese IME composition guards
    assert.equal(
      shouldSubmitComposerOnKeyDown({
        key: "Enter",
        isComposing: true,
        isMobileViewport: false,
      }),
      false
    );
    assert.equal(
      shouldSubmitComposerOnKeyDown({
        key: "Enter",
        keyCode: 229,
        isMobileViewport: false,
      }),
      false
    );
    assert.equal(
      shouldSubmitComposerOnKeyDown({
        key: "Process",
        keyCode: 229,
        isMobileViewport: false,
      }),
      false
    );
    // Mobile viewport Enter inserts newline (tap Send button explicitly)
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "Enter", shiftKey: false, isMobileViewport: true }),
      false
    );
    // Non-Enter keys never submit
    assert.equal(
      shouldSubmitComposerOnKeyDown({ key: "a", shiftKey: false, isMobileViewport: false }),
      false
    );
  });

  it("tracks near-bottom conversation scroll threshold cleanly so reading older messages is never yanked", () => {
    assert.equal(
      isNearConversationBottom({ scrollHeight: 1200, scrollTop: 700, clientHeight: 500 }),
      true
    );
    assert.equal(
      isNearConversationBottom({ scrollHeight: 1200, scrollTop: 640, clientHeight: 500 }),
      true
    );
    // Scrolled up > 80px from bottom -> NOT near bottom (show Jump to latest, disable auto-scroll)
    assert.equal(
      isNearConversationBottom({ scrollHeight: 1200, scrollTop: 500, clientHeight: 500 }),
      false
    );
    assert.equal(
      isNearConversationBottom({ scrollHeight: 400, scrollTop: 0, clientHeight: 500 }),
      true
    );
  });

  it("coordinates launcher visibility, feature gates, external modal yielding, and bottom clearance over BottomNav/cart/PWA banners", () => {
    // Hidden while aiEnabled is null or false (public AI off / unauthorized user)
    assert.equal(
      computeFloatingLauncherState({
        eligiblePath: true,
        aiEnabled: null,
        isOpen: false,
        hasExternalModalOpen: false,
        hasCartBar: false,
        hasBottomBanner: false,
      }).visible,
      false
    );
    assert.equal(
      computeFloatingLauncherState({
        eligiblePath: true,
        aiEnabled: false,
        isOpen: false,
        hasExternalModalOpen: false,
        hasCartBar: false,
        hasBottomBanner: false,
      }).visible,
      false
    );

    // Visible on eligible path when enabled, closed, and no modal open
    const base = computeFloatingLauncherState({
      eligiblePath: true,
      aiEnabled: true,
      isOpen: false,
      hasExternalModalOpen: false,
      hasCartBar: false,
      hasBottomBanner: false,
    });
    assert.equal(base.visible, true);
    assert.ok(base.mobileBottomOffsetClass.includes("safe-area-inset-bottom"));
    assert.equal(base.desktopBottomOffsetClass, "lg:bottom-6");

    // Yields cleanly when CustomizationModal / TownSelectorSheet / external modal is open
    assert.equal(
      computeFloatingLauncherState({
        eligiblePath: true,
        aiEnabled: true,
        isOpen: false,
        hasExternalModalOpen: true,
        hasCartBar: false,
        hasBottomBanner: false,
      }).visible,
      false
    );

    // Yields while chat overlay itself is open
    assert.equal(
      computeFloatingLauncherState({
        eligiblePath: true,
        aiEnabled: true,
        isOpen: true,
        hasExternalModalOpen: false,
        hasCartBar: false,
        hasBottomBanner: false,
      }).visible,
      false
    );

    // Shifts up cleanly above FloatingRequestBar or PWA update/install banners
    const aboveCart = computeFloatingLauncherState({
      eligiblePath: true,
      aiEnabled: true,
      isOpen: false,
      hasExternalModalOpen: false,
      hasCartBar: true,
      hasBottomBanner: false,
    });
    assert.equal(aboveCart.visible, true);
    assert.notEqual(aboveCart.mobileBottomOffsetClass, base.mobileBottomOffsetClass);
    assert.equal(aboveCart.desktopBottomOffsetClass, "lg:bottom-24");

    const aboveBanner = computeFloatingLauncherState({
      eligiblePath: true,
      aiEnabled: true,
      isOpen: false,
      hasExternalModalOpen: false,
      hasCartBar: false,
      hasBottomBanner: true,
    });
    assert.notEqual(aboveBanner.mobileBottomOffsetClass, base.mobileBottomOffsetClass);
    assert.ok(aboveBanner.mobileBottomOffsetClass.includes("12.25rem"));
    assert.equal(aboveBanner.desktopBottomOffsetClass, "lg:bottom-24");
  });

  it("derives Voice Glow strictly from real RMS amplitude (flat when silent, capped under reduced motion)", () => {
    assert.deepEqual(computeVoiceGlowMetrics(0, false), { opacity: 0, scaleY: 0 });
    assert.deepEqual(computeVoiceGlowMetrics(0.002, false), { opacity: 0, scaleY: 0 });
    const active = computeVoiceGlowMetrics(0.6, false);
    assert.ok(active.opacity > 0.5 && active.scaleY > 0.5);
    const reduced = computeVoiceGlowMetrics(0.9, true);
    assert.ok(reduced.opacity > 0 && reduced.opacity <= 0.45);
    assert.equal(reduced.scaleY, 0.35);
    assert.deepEqual(computeVoiceGlowMetrics(Number.NaN, false), { opacity: 0, scaleY: 0 });
  });

  it("enforces single shared launcher mount, lazy loading, portal dialog ARIA, voice cleanup on close, no inline mounts, and EN/BM/ZH copy", () => {
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
    const homeSrc = fs.readFileSync(path.join(process.cwd(), "src/components/HomeClient.tsx"), "utf8");
    const exploreSrc = fs.readFileSync(path.join(process.cwd(), "src/components/ExploreClient.tsx"), "utf8");
    const floatingSrc = fs.readFileSync(path.join(process.cwd(), "src/components/FloatingHiTownAi.tsx"), "utf8");
    const askAiSrc = fs.readFileSync(path.join(process.cwd(), "src/components/AskHiTownAi.tsx"), "utf8");
    const orbSrc = fs.readFileSync(path.join(process.cwd(), "src/components/AiThinkingOrb.tsx"), "utf8");
    const cssSrc = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const pkgRaw = fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8");

    // Single shared floating launcher in layout; zero inline AskHiTownAi mounts in Home or Explore
    assert.equal((layoutSrc.match(/<FloatingHiTownAi/g) || []).length, 1);
    assert.ok(layoutSrc.includes('id="hitown-app-shell"'));
    assert.equal(homeSrc.includes("AskHiTownAi"), false);
    assert.equal(exploreSrc.includes("AskHiTownAi"), false);

    // Lazy-loaded assistant & lazy-loaded MIT thinking-orbs (zero second mic hook / voice-glow package)
    assert.ok(floatingSrc.includes('import("@/components/AskHiTownAi")'));
    assert.ok(floatingSrc.includes("ssr: false"));
    assert.ok(floatingSrc.includes('data-testid="ask-hitown-ai-launcher"'));
    assert.ok(floatingSrc.includes("lastProbedKeyRef"));
    assert.equal(pkgRaw.includes('"voice-glow"'), false, "Must never install voice-glow second mic hook");
    assert.ok(pkgRaw.includes('"thinking-orbs"'));
    assert.ok(orbSrc.includes('from "thinking-orbs"'));
    assert.ok(orbSrc.includes("prefers-reduced-motion: reduce"));

    // Portal dialog semantics, scroll architecture, keyboard/IME, Jump to latest, voice cleanup on close
    assert.ok(askAiSrc.includes("createPortal"));
    assert.ok(askAiSrc.includes('role="dialog"'));
    assert.ok(askAiSrc.includes('aria-modal="true"'));
    assert.ok(askAiSrc.includes("visualViewport"));
    assert.ok(askAiSrc.includes("flex-1 min-h-0 overflow-y-auto"));
    assert.ok(askAiSrc.includes('data-testid="ask-hitown-ai-jump-latest"'));
    assert.ok(askAiSrc.includes('data-testid="ask-hitown-ai-budget-trigger"'));
    assert.ok(askAiSrc.includes('data-testid="ask-hitown-ai-voice-glow"'));
    assert.ok(askAiSrc.includes('data-testid="ask-hitown-ai-waveform"'));
    assert.ok(askAiSrc.includes("shouldSubmitComposerOnKeyDown"));
    assert.ok(askAiSrc.includes("if (!isOpen) {\n      stopAllVoiceActivity();") || askAiSrc.includes("if (!isOpen) {\r\n      stopAllVoiceActivity();"));
    assert.ok(askAiSrc.includes("registerOpenModal"));
    assert.equal(askAiSrc.includes("localStorage"), false, "Must NOT add persistent chat storage");

    // Launcher CSS has no continuous infinite bounce/pulse animation and honors prefers-reduced-motion
    assert.ok(cssSrc.includes(".hitown-ai-launcher"));
    assert.ok(cssSrc.includes(".hitown-voice-glow"));
    assert.equal(cssSrc.includes("hitown-ai-launcher-in 200ms cubic-bezier(0.22, 1, 0.36, 1) infinite"), false);
    assert.ok(cssSrc.includes("@media (prefers-reduced-motion: reduce)"));

    // All EN / BM / ZH floating chat copy populated
    for (const locale of ["en", "bm", "zh"] as const) {
      const c = AI_FLOATING_CHAT_COPY[locale];
      assert.ok(c.launcherCompactLabel.length > 0);
      assert.ok(c.minimizeCta.length > 0);
      assert.ok(c.closeCta.length > 0);
      assert.ok(c.expandCta.length > 0);
      assert.ok(c.compactCta.length > 0);
      assert.ok(c.jumpToLatestCta.length > 0);
      assert.ok(c.composerHintDesktop.length > 0);
      assert.ok(c.budgetShort(15, "Any").includes("15"));
      assert.equal(c.budgetShort(null, "Any"), "Any");
    }
  });
});
