/**
 * HT-AI08 Automated Multi-Viewport Headless Chrome Verification Script
 *
 * Uses local Google Chrome / Edge via Chrome DevTools Protocol (CDP) and
 * Node's native WebSocket — zero external browser runner dependencies.
 *
 * Usage:
 *   node tests/browser-floating-ai.mjs --url=http://localhost:3099 [--screenshotsDir=<dir>]
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [k, ...rest] = arg.replace(/^--/, "").split("=");
    return [k, rest.join("=") || "true"];
  })
);

const BASE_URL = (args.url || "http://localhost:3099").replace(/\/$/, "");
const SCREENSHOTS_DIR = args.screenshotsDir || null;

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not find Chrome/Edge binary. Set CHROME_PATH.");
}

async function launchChrome() {
  const chromeBin = findChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hitown-cdp-"));
  const proc = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools WS URL. stderr:\n${stderr}`));
    }, 15_000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}). stderr:\n${stderr}`));
    });
  });

  return { proc, wsUrl, userDataDir };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (err) => reject(err));
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) fn(msg.params);
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async close() {
    try {
      this.ws.close();
    } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSelector(cdp, selector, timeoutMs = 10_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await cdp.eval(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await sleep(120);
  }
  return false;
}

async function waitForAbsent(cdp, selector, timeoutMs = 6_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await cdp.eval(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (!found) return true;
    await sleep(100);
  }
  return false;
}

async function setViewport(cdp, width, height, mobile = false) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
  await sleep(220);
}

async function navigate(cdp, url) {
  const loaded = new Promise((resolve) => {
    const off = cdp.on("Page.loadEventFired", () => {
      off();
      resolve();
    });
  });
  await cdp.send("Page.navigate", { url });
  await Promise.race([loaded, sleep(12_000)]);
  await sleep(900);
}

async function capturePng(cdp, filename) {
  if (!SCREENSHOTS_DIR) return null;
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  const outPath = path.join(SCREENSHOTS_DIR, filename);
  fs.writeFileSync(outPath, Buffer.from(data, "base64"));
  return outPath;
}

async function main() {
  const { proc, wsUrl, userDataDir } = await launchChrome();
  const report = {
    baseUrl: BASE_URL,
    desktop: {},
    navigation: {},
    viewports: {},
    reducedMotion: {},
    standalonePwa: {},
    exclusions: {},
    screenshots: [],
    consoleErrors: [],
    pageErrors: [],
  };

  try {
    // Get first page target WebSocket
    const port = new URL(wsUrl).port;
    const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page");
    assert.ok(pageTarget?.webSocketDebuggerUrl, "Expected Chrome page target");

    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");

    const discoverRequests = [];
    cdp.on("Network.requestWillBeSent", (params) => {
      if (params.request?.url?.includes("/api/ai/discover")) {
        discoverRequests.push({
          method: params.request.method,
          url: params.request.url,
          ts: Date.now(),
        });
      }
    });
    cdp.on("Runtime.exceptionThrown", (params) => {
      report.pageErrors.push(params.exceptionDetails?.text || "Unhandled exception");
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") {
        report.consoleErrors.push(
          (params.args || []).map((a) => a.value ?? a.description ?? "").join(" ")
        );
      }
    });

    // Inject CLS observer before first navigation
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        window.__hitownCls = 0;
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) window.__hitownCls += entry.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
        } catch {}
      `,
    });

    // =========================================================================
    // 1. Desktop 1280x800 Home `/` — Initial hidden state, launcher, overlay, expand, Escape focus restore
    // =========================================================================
    await setViewport(cdp, 1280, 800, false);
    await navigate(cdp, `${BASE_URL}/`);
    assert.ok(
      await waitForSelector(cdp, '[data-testid="ask-hitown-ai-launcher"]'),
      "Floating launcher did not appear on Desktop Home"
    );
    await sleep(400); // allow one-shot 200ms entrance transition to settle

    const desktopClosed = await cdp.eval(`(() => {
      const launcher = document.querySelector('[data-testid="ask-hitown-ai-launcher"]');
      const rect = launcher.getBoundingClientRect();
      const runningAnims = launcher.getAnimations().filter((a) => a.playState === "running");
      return {
        inlineDialogCount: document.querySelectorAll('[data-testid="ask-hitown-ai"]').length,
        launcherCount: document.querySelectorAll('[data-testid="ask-hitown-ai-launcher"]').length,
        rect: { left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) },
        ariaLabel: launcher.getAttribute("aria-label"),
        ariaHasPopup: launcher.getAttribute("aria-haspopup"),
        runningIdleAnimations: runningAnims.length,
        cls: Number((window.__hitownCls || 0).toFixed(4)),
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);

    assert.equal(desktopClosed.inlineDialogCount, 0, "Chat overlay must be hidden by default");
    assert.equal(desktopClosed.launcherCount, 1, "Must render exactly one floating launcher");
    assert.ok(desktopClosed.rect.width >= 48 && desktopClosed.rect.height >= 48, "Launcher >= 48px touch target");
    assert.equal(desktopClosed.runningIdleAnimations, 0, "Zero idle animations while launcher is resting");
    assert.equal(desktopClosed.overflowX, false, "Zero horizontal overflow on desktop");
    report.desktop.closed = desktopClosed;

    const pDesktopClosed = await capturePng(cdp, "ht_ai08_home_desktop_closed.png");
    if (pDesktopClosed) report.screenshots.push(pDesktopClosed);

    // Click launcher -> verify lazy-loaded portal dialog opens
    await cdp.eval(`document.querySelector('[data-testid="ask-hitown-ai-launcher"]').click()`);
    assert.ok(
      await waitForSelector(cdp, '[data-testid="ask-hitown-ai"]'),
      "Floating overlay dialog did not open"
    );
    await sleep(300);

    const desktopOpen = await cdp.eval(`(() => {
      const dialog = document.querySelector('[data-testid="ask-hitown-ai"]');
      const rect = dialog.getBoundingClientRect();
      const portal = document.querySelector('[data-testid="ask-hitown-ai-portal"]');
      return {
        inBodyPortal: portal?.parentElement === document.body,
        role: dialog.getAttribute("role"),
        ariaModal: dialog.getAttribute("aria-modal"),
        hasGuestGate: Boolean(dialog.querySelector('[data-testid="ask-hitown-ai-guest-gate"]')),
        hasTownSubtitle: Boolean(dialog.querySelector('[data-testid="ask-hitown-ai-town"]')?.textContent?.trim()),
        hasCloseBtn: Boolean(dialog.querySelector('[data-testid="ask-hitown-ai-close"]')),
        hasExpandToggle: Boolean(dialog.querySelector('[data-testid="ask-hitown-ai-expand-toggle"]')),
        launcherHiddenWhileOpen: !document.querySelector('[data-testid="ask-hitown-ai-launcher"]'),
        rect: { width: Math.round(rect.width), height: Math.round(rect.height), right: Math.round(rect.right), bottom: Math.round(rect.bottom) },
      };
    })()`);

    assert.equal(desktopOpen.inBodyPortal, true, "Overlay must render in document.body portal");
    assert.equal(desktopOpen.role, "dialog");
    assert.equal(desktopOpen.ariaModal, "true");
    assert.equal(desktopOpen.hasCloseBtn, true);
    assert.equal(desktopOpen.launcherHiddenWhileOpen, true);
    assert.ok(desktopOpen.rect.width >= 420 && desktopOpen.rect.width <= 480, `Desktop width expected 420-480, got ${desktopOpen.rect.width}`);
    assert.ok(desktopOpen.rect.height >= 200 && desktopOpen.rect.height <= 780, `Desktop height expected <= 780, got ${desktopOpen.rect.height}`);
    report.desktop.open = desktopOpen;

    const pDesktopOpen = await capturePng(cdp, "ht_ai08_home_desktop_open.png");
    if (pDesktopOpen) report.screenshots.push(pDesktopOpen);

    // Expand toggle on desktop (shown when interactive chat is unlocked)
    if (desktopOpen.hasExpandToggle) {
      await cdp.eval(`document.querySelector('[data-testid="ask-hitown-ai-expand-toggle"]').click()`);
      await sleep(150);
      const expandedWidth = await cdp.eval(
        `Math.round(document.querySelector('[data-testid="ask-hitown-ai"]').getBoundingClientRect().width)`
      );
      assert.ok(expandedWidth > desktopOpen.rect.width, `Expected expanded width > ${desktopOpen.rect.width}, got ${expandedWidth}`);
      report.desktop.expandedWidth = expandedWidth;
    }

    // Escape closes dialog & restores focus to floating launcher
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    assert.ok(await waitForAbsent(cdp, '[data-testid="ask-hitown-ai"]'), "Escape did not close overlay");
    await sleep(180);
    const focusedAfterEscape = await cdp.eval(`document.activeElement?.getAttribute("data-testid")`);
    assert.equal(focusedAfterEscape, "ask-hitown-ai-launcher", "Focus must restore to launcher on Escape close");
    report.desktop.focusRestoredTo = focusedAfterEscape;

    // =========================================================================
    // 2. SPA Navigation `/` -> `/explore` -> `/deals` — zero duplicate GET /api/ai/discover polls
    // =========================================================================
    const pollsBeforeNav = discoverRequests.filter((r) => r.method === "GET").length;
    await cdp.eval(`document.querySelector('aside a[href="/explore"]')?.click()`);
    await sleep(900);
    const onExplore = await cdp.eval(`({
      pathname: location.pathname,
      launcherCount: document.querySelectorAll('[data-testid="ask-hitown-ai-launcher"]').length,
      inlineAiCount: document.querySelectorAll('[data-testid="ask-hitown-ai"]').length,
    })`);
    assert.equal(onExplore.pathname, "/explore");
    assert.equal(onExplore.launcherCount, 1);
    assert.equal(onExplore.inlineAiCount, 0);

    await cdp.eval(`document.querySelector('aside a[href="/deals"]')?.click()`);
    await sleep(900);
    const onDeals = await cdp.eval(`({
      pathname: location.pathname,
      launcherCount: document.querySelectorAll('[data-testid="ask-hitown-ai-launcher"]').length,
    })`);
    assert.equal(onDeals.pathname, "/deals");
    assert.equal(onDeals.launcherCount, 1);

    const pollsAfterNav = discoverRequests.filter((r) => r.method === "GET").length;
    assert.equal(pollsAfterNav, pollsBeforeNav, `Zero duplicate GET /api/ai/discover polls expected (before=${pollsBeforeNav}, after=${pollsAfterNav})`);
    report.navigation = { pollsBeforeNav, pollsAfterNav, onExplore, onDeals };

    // =========================================================================
    // 3. Multi-Viewport Matrix (320, 390, 475, 768, 844x390 landscape, 390x420 keyboard resize)
    // =========================================================================
    await cdp.eval(`document.querySelector('aside a[href="/"]')?.click()`);
    await sleep(700);

    for (const vp of [
      { name: "320x568", w: 320, h: 568, mobile: true },
      { name: "390x844", w: 390, h: 844, mobile: true },
      { name: "475x844", w: 475, h: 844, mobile: true },
      { name: "768x1024", w: 768, h: 1024, mobile: true },
      { name: "844x390_landscape", w: 844, h: 390, mobile: true },
    ]) {
      await setViewport(cdp, vp.w, vp.h, vp.mobile);
      const metrics = await cdp.eval(`(() => {
        const launcher = document.querySelector('[data-testid="ask-hitown-ai-launcher"]');
        const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
        const lr = launcher.getBoundingClientRect();
        const nr = nav ? nav.getBoundingClientRect() : null;
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
          launcherRect: { width: Math.round(lr.width), height: Math.round(lr.height), bottom: Math.round(lr.bottom), right: Math.round(lr.right) },
          navTop: nr ? Math.round(nr.top) : null,
          clearsBottomNav: nr ? lr.bottom <= nr.top + 1 : true,
        };
      })()`);

      assert.equal(metrics.overflowX, false, `Horizontal overflow at ${vp.name}`);
      assert.ok(metrics.launcherRect.width >= 48 && metrics.launcherRect.height >= 48, `Touch target >= 48px at ${vp.name}`);
      assert.equal(metrics.clearsBottomNav, true, `Launcher must clear BottomNav at ${vp.name} (launcher.bottom=${metrics.launcherRect.bottom}, nav.top=${metrics.navTop})`);

      if (vp.name === "390x844") {
        const pMobClosed = await capturePng(cdp, "ht_ai08_home_mobile_closed.png");
        if (pMobClosed) report.screenshots.push(pMobClosed);

        // Verify launcher yields when TownSelectorSheet modal opens
        await cdp.eval(`document.querySelector('header button[aria-label]')?.click()`);
        await sleep(250);
        const yieldedDuringTownSheet = await cdp.eval(`({
          townModalOpen: Boolean(document.querySelector('[data-hitown-modal="open"]')),
          launcherHidden: !document.querySelector('[data-testid="ask-hitown-ai-launcher"]'),
        })`);
        if (yieldedDuringTownSheet.townModalOpen) {
          assert.equal(yieldedDuringTownSheet.launcherHidden, true, "Launcher must hide when TownSelectorSheet is open");
          await cdp.eval(`document.querySelector('[data-hitown-modal="open"] button[aria-label="Close"]')?.click()`);
          await sleep(250);
        }
        metrics.yieldedDuringTownSheet = yieldedDuringTownSheet;

        // Open mobile full-screen overlay
        await cdp.eval(`document.querySelector('[data-testid="ask-hitown-ai-launcher"]').click()`);
        assert.ok(await waitForSelector(cdp, '[data-testid="ask-hitown-ai"]'), "Mobile overlay did not open");
        await sleep(250);
        const mobOpen = await cdp.eval(`(() => {
          const dialog = document.querySelector('[data-testid="ask-hitown-ai"]');
          const rect = dialog.getBoundingClientRect();
          const appShell = document.getElementById("hitown-app-shell");
          return {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            bodyOverflow: document.body.style.overflow,
            appShellInert: appShell?.hasAttribute("inert") || false,
          };
        })()`);
        assert.equal(mobOpen.width, 390);
        assert.ok(mobOpen.height <= 844 && mobOpen.height >= 800);
        assert.equal(mobOpen.bodyOverflow, "hidden");
        assert.equal(mobOpen.appShellInert, true);
        metrics.mobileOverlayOpen = mobOpen;

        const pMobOpen = await capturePng(cdp, "ht_ai08_home_mobile_open.png");
        if (pMobOpen) report.screenshots.push(pMobOpen);

        // Emulate virtual keyboard open resize (390x420)
        await setViewport(cdp, 390, 420, true);
        const keyboardResize = await cdp.eval(`(() => {
          const dialog = document.querySelector('[data-testid="ask-hitown-ai"]');
          const header = dialog.querySelector("header");
          const dr = dialog.getBoundingClientRect();
          const hr = header.getBoundingClientRect();
          return {
            dialogHeight: Math.round(dr.height),
            headerTop: Math.round(hr.top),
            headerVisible: hr.top >= 0 && hr.bottom <= 420,
          };
        })()`);
        assert.ok(keyboardResize.dialogHeight <= 420, `Dialog must fit 420px keyboard viewport, got ${keyboardResize.dialogHeight}`);
        assert.equal(keyboardResize.headerVisible, true, "Header must remain visible when keyboard opens");
        report.viewports["390x420_keyboard_emulated"] = keyboardResize;

        // Close mobile overlay
        await cdp.eval(`document.querySelector('[data-testid="ask-hitown-ai-close"]').click()`);
        assert.ok(await waitForAbsent(cdp, '[data-testid="ask-hitown-ai"]'));
      }

      report.viewports[vp.name] = metrics;
    }

    // =========================================================================
    // 4. Installed PWA standalone media & prefers-reduced-motion
    // =========================================================================
    await setViewport(cdp, 390, 844, true);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-reduced-motion", value: "reduce" },
        { name: "display-mode", value: "standalone" },
      ],
    });
    await sleep(200);
    const reducedAndStandalone = await cdp.eval(`(() => {
      const launcher = document.querySelector('[data-testid="ask-hitown-ai-launcher"]');
      const style = getComputedStyle(launcher);
      return {
        prefersReducedMotionMatches: matchMedia("(prefers-reduced-motion: reduce)").matches,
        standaloneMatches: matchMedia("(display-mode: standalone)").matches,
        launcherAnimationName: style.animationName,
        launcherTransitionProperty: style.transitionProperty,
        launcherVisible: Boolean(launcher),
      };
    })()`);
    assert.equal(reducedAndStandalone.prefersReducedMotionMatches, true);
    assert.equal(reducedAndStandalone.launcherAnimationName, "none");
    report.reducedMotion = reducedAndStandalone;

    // Reset media emulation
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });

    // =========================================================================
    // 5. Route Exclusions (`/admin/ai`, `/request/new`, `/offline`, `/me` guest)
    // =========================================================================
    const beforeAdminPolls = discoverRequests.length;
    await setViewport(cdp, 1280, 800, false);
    await navigate(cdp, `${BASE_URL}/admin/ai`);
    const adminCheck = await cdp.eval(`({
      pathname: location.pathname,
      launcherPresent: Boolean(document.querySelector('[data-testid="ask-hitown-ai-launcher"]')),
      overlayPresent: Boolean(document.querySelector('[data-testid="ask-hitown-ai"]')),
    })`);
    const adminDiscoverPolls = discoverRequests.length - beforeAdminPolls;
    assert.equal(adminCheck.launcherPresent, false, "Launcher MUST be hidden on /admin/ai");
    assert.equal(adminCheck.overlayPresent, false, "Overlay MUST be hidden on /admin/ai");
    assert.equal(adminDiscoverPolls, 0, "Zero /api/ai/discover polls allowed on /admin/ai");
    report.exclusions.adminAi = { ...adminCheck, discoverPolls: adminDiscoverPolls };

    for (const excludedPath of ["/request/new", "/offline", "/me"]) {
      await navigate(cdp, `${BASE_URL}${excludedPath}`);
      const present = await cdp.eval(`Boolean(document.querySelector('[data-testid="ask-hitown-ai-launcher"]'))`);
      assert.equal(present, false, `Launcher must be hidden on ${excludedPath}`);
      report.exclusions[excludedPath] = { launcherPresent: present };
    }

    assert.equal(report.pageErrors.length, 0, `Uncaught page errors: ${report.pageErrors.join("; ")}`);

    console.log(JSON.stringify({ ok: true, report }, null, 2));
    await cdp.close();
  } finally {
    try {
      proc.kill();
    } catch {}
    await sleep(300);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("HT-AI08 Browser Verification FAILED:", err);
  process.exit(1);
});
