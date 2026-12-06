import type { UserBalance } from "@meantime/shared";
// Import the leaf module: the shared barrel would pull zod/db code into the
// popup bundle just to read three pacing numbers.
import { PACING, PLATFORM_IDS } from "@meantime/shared/constants";
import {
  CONTENT_MODE_COPY,
  DISPLAY_MODE_COPY,
  PAUSE_MINUTES_INDEFINITE,
  PAUSE_MINUTES_UNTIL_RESTART,
  PAUSE_OPTIONS,
  PLATFORM_LABELS,
  type ContentMode,
} from "@meantime/shared/pill";
import { WEB_BASE, apiFetch, getApiBase, setApiBase } from "../../lib/api-client";
import {
  AuthError,
  authenticate,
  signOut,
  verifyMfa,
  type AuthMode,
  type MfaChallenge,
} from "../../lib/session";
import { IS_DEV_MODE } from "../../lib/mode";
import {
  DEFAULT_AD_REQUEST_LIMIT,
  getSettings,
  PAUSE_INDEFINITE,
  PAUSE_UNTIL_RESTART,
  pauseState,
  saveSettings,
  STORAGE_KEYS,
  storageGet,
  storageSet,
  type AdRequestLimit,
  type ExtensionSettings,
  type Identity,
  type PacingSnapshot,
  type PromptCounter,
} from "../../lib/storage";

type PopupColorMode = "light" | "dark";

const systemLight = window.matchMedia("(prefers-color-scheme: light)");

function applyColorMode(mode: PopupColorMode): void {
  document.documentElement.dataset.colorMode = mode;
  const toggle = document.getElementById("theme-toggle");
  if (!toggle) return;
  const label = mode === "light" ? "Switch to dark mode" : "Switch to light mode";
  toggle.title = label;
  toggle.setAttribute("aria-label", label);
}

// Paint the system scheme before storage answers, so the popup does not
// flash dark on a light desktop; a saved choice then overrides it.
applyColorMode(systemLight.matches ? "light" : "dark");

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing popup element: ${id}`);
  return node as T;
}

async function init(): Promise<void> {
  let colorMode = await storageGet<PopupColorMode | null>(STORAGE_KEYS.POPUP_COLOR_MODE, null);
  if (colorMode) applyColorMode(colorMode);
  systemLight.addEventListener("change", (event) => {
    if (!colorMode) applyColorMode(event.matches ? "light" : "dark");
  });
  el<HTMLButtonElement>("theme-toggle").addEventListener("click", () => {
    colorMode = document.documentElement.dataset.colorMode === "light" ? "dark" : "light";
    applyColorMode(colorMode);
    void storageSet(STORAGE_KEYS.POPUP_COLOR_MODE, colorMode);
  });

  let settings = await getSettings();
  let authMode: AuthMode = "login";
  // Held only while the popup is open; a closed popup starts again at the password.
  let mfaChallenge: MfaChallenge | null = null;

  const authView = el<HTMLElement>("auth-view");
  const appView = el<HTMLElement>("app-view");
  const authForm = el<HTMLFormElement>("auth-form");
  const authEmail = el<HTMLInputElement>("auth-email");
  const authPassword = el<HTMLInputElement>("auth-password");
  const authHint = el<HTMLElement>("auth-hint");
  const authForgot = el<HTMLButtonElement>("auth-forgot");
  const authReveal = el<HTMLButtonElement>("auth-reveal");
  const authCaps = el<HTMLElement>("auth-caps");
  const authError = el<HTMLElement>("auth-error");
  const authSubmit = el<HTMLButtonElement>("auth-submit");
  const authToggle = el<HTMLButtonElement>("auth-toggle");
  const codeForm = el<HTMLFormElement>("auth-code-form");
  const codeInput = el<HTMLInputElement>("auth-code");
  const codeError = el<HTMLElement>("auth-code-error");
  const codeSubmit = el<HTMLButtonElement>("auth-code-submit");
  const codeBack = el<HTMLButtonElement>("auth-code-back");
  const apiBase = el<HTMLInputElement>("api-base");
  const saveServer = el<HTMLButtonElement>("save-server");
  const serverNote = el<HTMLElement>("server-note");
  const introView = el<HTMLElement>("intro-view");
  const introDismiss = el<HTMLButtonElement>("intro-dismiss");
  const accountEmail = el<HTMLElement>("account-email");
  const signOutButton = el<HTMLButtonElement>("sign-out");

  const enabled = el<HTMLInputElement>("enabled");
  const placementRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>("input[name='placement']"),
  );
  const maxDuration = el<HTMLInputElement>("max-duration");
  const maxDurationLabel = el<HTMLElement>("max-duration-label");
  const theme = el<HTMLSelectElement>("theme");
  const pauseBanner = el<HTMLElement>("pause-banner");
  const pauseDetail = el<HTMLElement>("pause-detail");
  const pauseResume = el<HTMLButtonElement>("pause-resume");
  const pauseDuration = el<HTMLSelectElement>("pause-duration");
  const pauseApply = el<HTMLButtonElement>("pause-apply");
  const pauseRow = el<HTMLElement>("pause-row");
  const displayModeRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>("input[name='displayMode']"),
  );
  const contentModeRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>("input[name='contentMode']"),
  );
  const contentModeHint = el<HTMLElement>("content-mode-hint");
  const displayModeHint = el<HTMLElement>("display-mode-hint");
  const adsOnlyGroups = Array.from(document.querySelectorAll<HTMLElement>("[data-ads-only]"));
  const siteToggles = el<HTMLElement>("site-toggles");
  const statBalance = el<HTMLElement>("stat-balance");
  const statCache = el<HTMLElement>("stat-cache");
  const statPending = el<HTMLElement>("stat-pending");
  const rateLimitBox = el<HTMLElement>("rate-limit");
  const rateLimitLabel = el<HTMLElement>("rate-limit-label");
  const rateLimitValue = el<HTMLElement>("rate-limit-value");
  const rateTrack = el<HTMLElement>("rate-track");
  const rateFill = el<HTMLElement>("rate-fill");
  const rateDetail = el<HTMLElement>("rate-detail");
  const syncNow = el<HTMLButtonElement>("sync-now");
  const settingsToggle = el<HTMLButtonElement>("settings-toggle");
  const overviewSection = el<HTMLElement>("overview-section");
  const settingsSection = el<HTMLElement>("settings-section");
  const powerLabel = el<HTMLElement>("power-label");
  let signedIn = false;

  apiBase.value = await getApiBase();
  // The server field is a development aid; store builds use their fixed API.
  if (!IS_DEV_MODE) apiBase.closest("details")?.remove();

  // Every label below comes from @meantime/shared/pill, the same copy the
  // in-page pill and the web previews use, so the three never drift apart.
  for (const node of document.querySelectorAll<HTMLElement>("[data-mode-label]")) {
    const copy = DISPLAY_MODE_COPY[node.dataset.modeLabel === "wait_time_only" ? "wait_time_only" : "persist_until_5s"];
    node.textContent = copy.label;
    node.closest("label")?.setAttribute("title", copy.description);
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-content-label]")) {
    const copy = CONTENT_MODE_COPY[node.dataset.contentLabel === "insights" ? "insights" : "ads"];
    node.textContent = copy.label;
    node.closest("label")?.setAttribute("title", copy.description);
  }
  pauseDuration.replaceChildren(
    ...PAUSE_OPTIONS.map(({ minutes, label }) => {
      const option = document.createElement("option");
      option.value = String(minutes);
      option.textContent = label;
      return option;
    }),
  );

  const siteInputs = new Map<string, HTMLInputElement>();
  for (const id of PLATFORM_IDS) {
    const row = document.createElement("div");
    row.className = "popup-site-setting";
    const name = document.createElement("span");
    name.textContent = PLATFORM_LABELS[id];
    const toggle = document.createElement("label");
    toggle.className = "switch";
    toggle.setAttribute("aria-label", `Show on ${PLATFORM_LABELS[id]}`);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", async () => {
      settings = { ...settings, platforms: { ...settings.platforms, [id]: input.checked } };
      await saveSettings({ platforms: settings.platforms });
    });
    toggle.append(input, document.createElement("i"));
    row.append(name, toggle);
    siteToggles.append(row);
    siteInputs.set(id, input);
  }

  /** Mirror every stored setting onto the controls. */
  function renderControls(): void {
    for (const radio of placementRadios) radio.checked = radio.value === settings.placement;
    for (const radio of displayModeRadios) radio.checked = radio.value === settings.displayMode;
    for (const radio of contentModeRadios) radio.checked = radio.value === settings.contentMode;
    theme.value = settings.theme ?? "auto";
    maxDuration.value = String(settings.maxAdDurationSec ?? 15);
    maxDurationLabel.textContent = `${settings.maxAdDurationSec ?? 15}s`;
    contentModeHint.textContent = CONTENT_MODE_COPY[settings.contentMode].description;
    displayModeHint.textContent = DISPLAY_MODE_COPY[settings.displayMode].description;
    // Ad-only controls (how long an ad stays, its maximum length) mean nothing
    // when no ad is ever requested.
    for (const group of adsOnlyGroups) group.hidden = settings.contentMode === "insights";
    for (const id of PLATFORM_IDS) {
      const input = siteInputs.get(id);
      if (input) input.checked = settings.platforms[id];
    }
  }

  function renderPause(): void {
    const state = pauseState(settings);
    enabled.checked = settings.enabled;
    powerLabel.textContent = settings.enabled ? "Making time count" : "Taking a pause";
    pauseBanner.hidden = !state.paused;
    pauseRow.hidden = state.paused;
    if (!state.paused) return;
    pauseDetail.textContent = state.untilRestart
      ? "No ads will show until you restart the browser."
      : state.indefinite
        ? "No ads will show and nothing new will be earned."
        : `Resumes in ~${Math.max(
            1,
            Math.ceil((state.resumesAt - Date.now()) / 60_000),
          )} min.`;
  }

  /**
   * Ad-only capacity meter. Local prompt pacing and server 429s both land here,
   * so "nothing is happening" is distinguishable from "the ad limit is spent".
   * The AI site itself is never throttled by MeanTime.
   */
  async function renderRateLimit(): Promise<void> {
    if (!signedIn) {
      rateLimitBox.hidden = true;
      return;
    }
    rateLimitBox.hidden = false;

    const now = Date.now();
    const [limit, pacing, counter] = await Promise.all([
      storageGet<AdRequestLimit>(STORAGE_KEYS.AD_REQUEST_LIMIT, DEFAULT_AD_REQUEST_LIMIT),
      storageGet<PacingSnapshot | null>(STORAGE_KEYS.PACING_STATE, null),
      storageGet<PromptCounter>(STORAGE_KEYS.AD_COUNTER, { windowStart: now, count: 0 }),
    ]);

    const counterLive = now - counter.windowStart < PACING.WINDOW_SECONDS * 1_000;
    const adsShown = counterLive ? counter.count : 0;
    const pacingFresh = !!pacing && now - pacing.updatedAt < PACING.WINDOW_SECONDS * 1_000;

    let percent = Math.min(100, Math.round((adsShown / PACING.TIER2_MAX_PER_HOUR) * 100));
    let severity: "ok" | "warn" | "limited" = "ok";
    let label = "Ad capacity";
    let value = `${Math.max(0, PACING.TIER1_MAX_PER_HOUR - adsShown)} full-speed ads left`;
    let detail = "Only ad requests are limited — your AI chats are never throttled.";
    let resumesAt = 0;

    if (limit.limitedUntil > now) {
      severity = "limited";
      percent = 100;
      label = "Ad rate limit exhausted";
      resumesAt = limit.limitedUntil;
      detail = "The server paused ad requests. Your AI chats are unaffected.";
    } else if (pacingFresh && pacing.tier === 3) {
      severity = "limited";
      percent = 100;
      label = "Ad rate limit exhausted";
      resumesAt = pacing.updatedAt + PACING.WINDOW_SECONDS * 1_000;
      detail = "Ads are paused for this hour. Your AI chats are unaffected.";
    } else if (adsShown >= PACING.TIER2_MAX_PER_HOUR) {
      severity = "limited";
      percent = 100;
      label = "Ad rate limit exhausted";
      resumesAt = counter.windowStart + PACING.WINDOW_SECONDS * 1_000;
      detail = "Hourly ad limit reached. Your AI chats are unaffected.";
    } else if (adsShown >= PACING.TIER1_MAX_PER_HOUR || (pacingFresh && pacing.tier === 2)) {
      severity = "warn";
      percent = Math.max(
        percent,
        Math.round((PACING.TIER1_MAX_PER_HOUR / PACING.TIER2_MAX_PER_HOUR) * 100),
      );
      label = "Ad rate limit: throttled";
      value = "Every 3rd ad";
      detail = "High ad volume — ads are throttled, not your AI. Chats are unaffected.";
    }

    if (resumesAt > now) {
      value = `Resumes in ~${Math.max(1, Math.ceil((resumesAt - now) / 60_000))} min`;
    }

    rateLimitLabel.textContent = label;
    rateLimitValue.textContent = value;
    rateDetail.textContent = detail;
    rateFill.style.width = `${percent}%`;
    rateTrack.setAttribute("aria-valuenow", String(percent));
    rateLimitBox.classList.toggle("warn", severity === "warn");
    rateLimitBox.classList.toggle("limited", severity === "limited");
  }

  function setAuthMode(mode: AuthMode): void {
    authMode = mode;
    const registering = mode === "register";
    authSubmit.textContent = registering ? "Create account" : "Sign in";
    authToggle.textContent = registering
      ? "Already have an account? Sign in"
      : "New here? Create an account";
    authHint.hidden = !registering;
    authForgot.hidden = registering;
    authPassword.autocomplete = registering ? "new-password" : "current-password";
    authPassword.minLength = registering ? 10 : 1;
    authError.hidden = true;
  }

  async function loadStatus(): Promise<void> {
    try {
      const status = (await chrome.runtime.sendMessage({ type: "cache_status" })) as {
        size: number;
        pending: number;
      } | null;
      statCache.textContent = status ? String(status.size) : "–";
      statPending.textContent = status ? String(status.pending) : "–";
    } catch {
      statCache.textContent = "–";
      statPending.textContent = "–";
    }
  }

  async function loadBalance(): Promise<void> {
    try {
      const balance = await apiFetch<UserBalance>("/me/balance");
      // Reference design shows the vault at 3 decimals (micro-dollar precision).
      statBalance.textContent = `$${(balance.availableMicro / 1_000_000).toFixed(4)}`;
    } catch {
      statBalance.textContent = "–";
    }
  }

  async function renderSession(): Promise<void> {
    const identity = await storageGet<Identity | null>(STORAGE_KEYS.IDENTITY, null);
    signedIn = !!identity;
    authView.hidden = signedIn;
    appView.hidden = !signedIn;
    // Settings live in the signed-in view; signed out the button opened nothing.
    settingsToggle.hidden = !signedIn;
    if (!identity) {
      statBalance.textContent = "–";
      statCache.textContent = "–";
      statPending.textContent = "–";
      rateLimitBox.hidden = true;
      return;
    }
    accountEmail.textContent = identity.email ?? identity.userId.slice(0, 8);
    void loadStatus();
    void loadBalance();
    void renderRateLimit();
    void chrome.runtime.sendMessage({ type: "prefetch_now" }).then(() => loadStatus()).catch(() => undefined);
  }

  authToggle.addEventListener("click", () => {
    setAuthMode(authMode === "login" ? "register" : "login");
  });

  saveServer.addEventListener("click", async () => {
    serverNote.textContent = "";
    try {
      await setApiBase(apiBase.value);
      apiBase.value = await getApiBase();
      serverNote.textContent = "Saved.";
    } catch (err) {
      serverNote.textContent = err instanceof Error ? err.message : "Could not save that URL.";
    }
  });

  authForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitAuth();
  });

  async function submitAuth(): Promise<void> {
    authError.hidden = true;
    const email = authEmail.value.trim();
    const password = authPassword.value;
    if (!email) {
      authError.textContent = "Enter your email.";
      authError.hidden = false;
      return;
    }
    if (authMode === "register" && password.length < 10) {
      authError.textContent = "Use a password of at least 10 characters.";
      authError.hidden = false;
      return;
    }
    if (!password) {
      authError.textContent = "Enter your password.";
      authError.hidden = false;
      return;
    }

    authSubmit.disabled = true;
    try {
      await setApiBase(apiBase.value);
      const result = await authenticate(authMode, email, password);
      authPassword.value = "";
      // Do not leave the next account's password on screen.
      if (authPassword.type === "text") authReveal.click();
      if (result.kind === "mfa") {
        showCodeStep(result.challenge);
        return;
      }
      await finishSignIn();
    } catch (err) {
      authError.textContent =
        err instanceof Error ? err.message : "Could not sign in. Try again.";
      authError.hidden = false;
      // Development builds: put the server field in view next to the error.
      if (err instanceof AuthError && err.code === "network_error") {
        apiBase.closest("details")?.setAttribute("open", "");
      }
    } finally {
      authSubmit.disabled = false;
    }
  }

  async function finishSignIn(): Promise<void> {
    await chrome.runtime.sendMessage({ type: "prefetch_now" }).catch(() => undefined);
    await renderSession();
  }

  function showCodeStep(challenge: MfaChallenge | null): void {
    mfaChallenge = challenge;
    const coding = challenge !== null;
    authForm.hidden = coding;
    codeForm.hidden = !coding;
    codeInput.value = "";
    codeError.hidden = true;
    if (coding) codeInput.focus();
    else authPassword.focus();
  }

  codeBack.addEventListener("click", () => showCodeStep(null));

  codeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitCode();
  });

  async function submitCode(): Promise<void> {
    const challenge = mfaChallenge;
    if (!challenge) return;
    const code = codeInput.value.trim();
    if (code.length < 6) {
      codeError.textContent = "Enter the 6-digit code or a recovery code.";
      codeError.hidden = false;
      return;
    }
    codeError.hidden = true;
    codeSubmit.disabled = true;
    try {
      await verifyMfa(challenge, code);
      showCodeStep(null);
      await finishSignIn();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not sign in. Try again.";
      // An expired challenge cannot be retried with another code.
      if (err instanceof AuthError && err.code === "mfa_challenge_expired") {
        showCodeStep(null);
        authError.textContent = message;
        authError.hidden = false;
        return;
      }
      codeError.textContent = message;
      codeError.hidden = false;
    } finally {
      codeSubmit.disabled = false;
    }
  }

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      // Settle already-watched impressions while the session is still valid.
      await chrome.runtime.sendMessage({ type: "flush_now" }).catch(() => undefined);
      await signOut();
      await renderSession();
    } finally {
      signOutButton.disabled = false;
    }
  });

  enabled.checked = settings.enabled;
  renderControls();
  for (const radio of placementRadios) {
    radio.addEventListener("change", async () => {
      if (!radio.checked) return;
      settings = { ...settings, placement: radio.value as ExtensionSettings["placement"] };
      await saveSettings({ placement: settings.placement });
    });
  }
  for (const radio of displayModeRadios) {
    radio.addEventListener("change", async () => {
      if (!radio.checked) return;
      settings = { ...settings, displayMode: radio.value as ExtensionSettings["displayMode"] };
      renderControls();
      await saveSettings({ displayMode: settings.displayMode });
    });
  }
  for (const radio of contentModeRadios) {
    radio.addEventListener("change", async () => {
      if (!radio.checked) return;
      const contentMode: ContentMode = radio.value === "insights" ? "insights" : "ads";
      settings = { ...settings, contentMode };
      renderControls();
      await saveSettings({ contentMode });
    });
  }

  enabled.addEventListener("change", async () => {
    settings = enabled.checked
      ? { ...settings, enabled: true, snoozedUntil: 0 }
      : { ...settings, enabled: false };
    await saveSettings({ enabled: settings.enabled, snoozedUntil: settings.snoozedUntil });
    renderPause();
    if (settings.enabled) {
      void chrome.runtime.sendMessage({ type: "prefetch_now" }).then(() => loadStatus()).catch(() => undefined);
    }
  });

  pauseResume.addEventListener("click", async () => {
    settings = { ...settings, enabled: true, snoozedUntil: 0 };
    await saveSettings({ enabled: true, snoozedUntil: 0 });
    renderPause();
    void chrome.runtime.sendMessage({ type: "prefetch_now" }).then(() => loadStatus()).catch(() => undefined);
  });

  pauseApply.addEventListener("click", async () => {
    const minutes = Number(pauseDuration.value);
    if (!Number.isFinite(minutes)) return;
    const snoozedUntil =
      minutes === PAUSE_MINUTES_UNTIL_RESTART
        ? PAUSE_UNTIL_RESTART
        : minutes === PAUSE_MINUTES_INDEFINITE
          ? PAUSE_INDEFINITE
          : Date.now() + minutes * 60_000;
    settings = { ...settings, enabled: true, snoozedUntil };
    await saveSettings({ enabled: true, snoozedUntil });
    renderPause();
  });

  authForgot.addEventListener("click", () => {
    // The web page asks for the email itself; keep it out of the URL.
    void chrome.tabs.create({ url: `${WEB_BASE}/forgot-password` });
  });

  authReveal.addEventListener("click", () => {
    const show = authPassword.type === "password";
    authPassword.type = show ? "text" : "password";
    const label = show ? "Hide password" : "Show password";
    authReveal.setAttribute("aria-pressed", String(show));
    authReveal.setAttribute("aria-label", label);
    authReveal.title = label;
    authPassword.focus();
  });

  // Reads only the modifier state, never the key or the field's value.
  const checkCapsLock = (event: KeyboardEvent): void => {
    authCaps.hidden = !event.getModifierState("CapsLock");
  };
  authPassword.addEventListener("keydown", checkCapsLock);
  authPassword.addEventListener("keyup", checkCapsLock);
  authPassword.addEventListener("blur", () => {
    authCaps.hidden = true;
  });

  settingsToggle.addEventListener("click", () => {
    const toSettings = !overviewSection.hidden;
    overviewSection.hidden = toSettings;
    settingsSection.hidden = !toSettings;
    settingsToggle.title = toSettings ? "Overview" : "Settings";
    settingsToggle.setAttribute("aria-label", settingsToggle.title);
    settingsToggle.setAttribute("aria-expanded", String(toSettings));
  });

  maxDuration.addEventListener("input", () => {
    maxDurationLabel.textContent = `${maxDuration.value}s`;
  });

  maxDuration.addEventListener("change", async () => {
    const val = Math.max(2, Math.min(15, Number(maxDuration.value)));
    settings = { ...settings, maxAdDurationSec: val };
    await saveSettings({ maxAdDurationSec: val });
    void chrome.runtime.sendMessage({ type: "prefetch_now" }).then(() => loadStatus()).catch(() => undefined);
  });

  theme.addEventListener("change", async () => {
    settings = { ...settings, theme: theme.value as ExtensionSettings["theme"] };
    await saveSettings({ theme: settings.theme });
  });

  introView.hidden = await storageGet<boolean>(STORAGE_KEYS.FIRST_RUN_SEEN, false);
  introDismiss.addEventListener("click", () => {
    introView.hidden = true;
    // Show it once per install; the popup stays the place to change settings.
    void storageSet(STORAGE_KEYS.FIRST_RUN_SEEN, true);
  });

  renderPause();
  setAuthMode("login");
  await renderSession();

  // A pause started in the in-page widget (or a timer running out) must show
  // up here without reopening the popup.
  setInterval(renderPause, 30_000);
  // Keep the countdown/bar live while the popup is open.
  setInterval(() => void renderRateLimit(), 1_000);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEYS.IDENTITY]) void renderSession();
    if (
      changes[STORAGE_KEYS.AD_COUNTER] ||
      changes[STORAGE_KEYS.PACING_STATE] ||
      changes[STORAGE_KEYS.AD_REQUEST_LIMIT]
    ) {
      void renderRateLimit();
    }
    if (changes[STORAGE_KEYS.SETTINGS]) {
      void getSettings().then((next) => {
        settings = next;
        renderControls();
        renderPause();
        if (settings.enabled && settings.contentMode === "ads") {
          void chrome.runtime
            .sendMessage({ type: "prefetch_now" })
            .then(() => loadStatus())
            .catch(() => undefined);
        }
      });
    }
  });

  syncNow.addEventListener("click", async () => {
    syncNow.disabled = true;
    syncNow.textContent = "Syncing…";
    try {
      await chrome.runtime.sendMessage({ type: "flush_now" });
      await loadStatus();
      await loadBalance();
      syncNow.textContent = "✓ Synced";
      setTimeout(() => {
        syncNow.textContent = "↻ Sync pending now";
        syncNow.disabled = false;
      }, 1500);
    } catch {
      syncNow.textContent = "Sync failed";
      setTimeout(() => {
        syncNow.textContent = "↻ Sync pending now";
        syncNow.disabled = false;
      }, 2000);
    }
  });

  el<HTMLButtonElement>("open-payouts").addEventListener("click", () => {
    void chrome.tabs.create({ url: `${WEB_BASE}/payouts` });
  });
  el<HTMLButtonElement>("open-dashboard").addEventListener("click", () => {
    void chrome.tabs.create({ url: `${WEB_BASE}/dashboard` });
  });
  el<HTMLButtonElement>("open-dashboard-link").addEventListener("click", () => {
    void chrome.tabs.create({ url: `${WEB_BASE}/dashboard` });
  });
  el<HTMLButtonElement>("open-site").addEventListener("click", () => {
    void chrome.tabs.create({ url: WEB_BASE });
  });
  el<HTMLButtonElement>("open-depiction").addEventListener("click", () => {
    // The extension-route depiction page bundled inside this extension
    // (web_accessible_resources): the ad slot + insight card exactly as the
    // content script renders them.
    void chrome.tabs.create({ url: chrome.runtime.getURL("depiction.html") });
  });
  el<HTMLButtonElement>("open-privacy").addEventListener("click", () => {
    void chrome.tabs.create({ url: `${WEB_BASE}/privacy` });
  });
  el<HTMLButtonElement>("open-terms").addEventListener("click", () => {
    void chrome.tabs.create({ url: `${WEB_BASE}/terms` });
  });
}

void init();
