import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Settings2,
  ArrowUpRight,
  Zap,
  Clock3,
  Check,
  Power,
  ChevronDown,
} from "lucide-react";
import { BrandMark } from "./Brand";
import { Switch } from "../ui/switch";
import { ExtensionControls } from "../chat/ExtensionControls";
import { money } from "../store";
import {
  AD_PAUSE_LABEL,
  PAUSE_MINUTES_INDEFINITE,
  PAUSE_OPTIONS,
} from "@meantime/shared/pill";
import { isPausedNow } from "../chat/useChatFlow";
import { platforms } from "../content";
import type { ChatSettings } from "../chat/useChatFlow";

export interface ExtensionPopupCardProps {
  settings: ChatSettings;
  onChange: (settings: Partial<ChatSettings>) => void;
  disabled?: boolean;
  site?: string;
  onSiteChange?: (site: string) => void;
  /** `null` renders the "—" placeholder (signed-out preview). */
  balanceMills?: number | null;
  views?: number | null;
  seconds?: number | null;
  id?: string;
}

export function ExtensionPopupCard({
  settings,
  onChange,
  disabled = false,
  site = "ChatGPT",
  onSiteChange,
  balanceMills = 0,
  views = 0,
  seconds = 0,
  id,
}: ExtensionPopupCardProps) {
  const [tab, setTab] = useState<"overview" | "settings">("overview");
  const settingsToggleLabel =
    tab === "overview" ? "Show configuration and supported sites" : "Back to overview";
  const [configAccordionOpen, setConfigAccordionOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [pauseChoice, setPauseChoice] = useState<number>(PAUSE_OPTIONS[0]?.minutes ?? 10);

  // 1-second ticker for countdown
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pausedUntil = settings.pausedUntil ?? null;
  const isIndefiniteOff = !settings.enabled && !pausedUntil;
  const isTimedPause = pausedUntil != null && pausedUntil > now;
  const isPaused = isPausedNow(settings, now);
  const remainingMs = pausedUntil ? Math.max(0, pausedUntil - now) : 0;

  // Auto-enable after pause duration has passed from moment of setting
  useEffect(() => {
    if (pausedUntil && now >= pausedUntil && !settings.enabled) {
      onChange({ enabled: true, pausedUntil: null });
    }
  }, [now, pausedUntil, settings.enabled, onChange]);

  // The same list as the pill's ⏸ menu and the real popup. "For N minutes"
  // means N minutes from now, not added to a running pause. The web preview
  // has no browser session, so both open-ended options mean "until resumed".
  const pauseFor = (minutes: number) => {
    if (minutes < 0) {
      handleTurnOff();
      return;
    }
    onChange({ enabled: false, pausedUntil: Date.now() + minutes * 60_000 });
  };

  const handleTurnOff = () => {
    onChange({
      enabled: false,
      pausedUntil: null,
    });
  };

  const handleResume = () => {
    onChange({
      enabled: true,
      pausedUntil: null,
    });
  };

  const formatTimeRemaining = (ms: number): string => {
    const totalSec = Math.ceil(ms / 1000);
    if (totalSec <= 0) return "0s";
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${secs}s`;
    return `${secs}s`;
  };

  const disableSection = (
    <div
      className="popup-disable-panel"
      data-testid="extension-disable-section"
    >
      {isPaused && (
        <div
          className={`disable-status-banner ${isIndefiniteOff ? "is-off" : "is-timed"}`}
        >
          <div className="status-banner-content">
            <strong className="status-banner-title">
              {isIndefiniteOff ? "Turned off" : "Taking a pause"}
            </strong>
            <p className="status-banner-sub">
              {isIndefiniteOff
                ? "MeanTime is off. You won't see ads until turned back on."
                : remainingMs > 0
                  ? `Resumes in ~${formatTimeRemaining(remainingMs)}`
                  : "Resuming..."}
            </p>
          </div>
          <button
            type="button"
            className={`disable-resume-btn ${isIndefiniteOff ? "is-turn-on" : ""}`}
            onClick={handleResume}
            disabled={disabled}
            data-testid="extension-resume-btn"
          >
            {isIndefiniteOff ? "Turn on" : "Resume now"}
          </button>
        </div>
      )}

      <div className="disable-options-title">{AD_PAUSE_LABEL}</div>

      <div className="disable-options-grid is-pause-list">
        {PAUSE_OPTIONS.map(({ minutes, label }) => (
          <button
            key={minutes}
            type="button"
            className={`disable-duration-btn ${
              minutes === PAUSE_MINUTES_INDEFINITE && isIndefiniteOff
                ? "active"
                : ""
            }`}
            data-testid={`extension-disable-${minutes}`}
            disabled={disabled}
            onClick={() => pauseFor(minutes)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <section className="extension-popup" data-testid="extension-popup">
      {/* Header: displays calm, non-blinking visual feedback on active status */}
      <div className="popup-header">
        <div className="flex items-center gap-2">
          <BrandMark />
          <strong>meantime</strong>
          <span
            className={`status-indicator-tag ${
              isIndefiniteOff ? "off" : isTimedPause ? "paused" : "active"
            }`}
            data-testid="extension-status-indicator"
          >
            {isIndefiniteOff
              ? "OFF"
              : isTimedPause
                ? `PAUSED · ${formatTimeRemaining(remainingMs)}`
                : "ACTIVE"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={settingsToggleLabel}
            aria-label={settingsToggleLabel}
            aria-pressed={tab === "settings"}
            data-testid="extension-settings-toggle"
            className={`popup-icon-btn ${tab === "settings" ? "active" : ""}`}
            onClick={() => setTab(tab === "overview" ? "settings" : "overview")}
          >
            <Settings2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {tab === "overview" ? (
        <>
          {/* If paused or turned off, provide an immediate compact feedback banner on front page with instant Resume */}
          {isPaused && (
            <div
              className={`front-status-bar ${isIndefiniteOff ? "is-off" : "is-timed"}`}
              data-testid="extension-front-status-bar"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="mono text-[9.5px] uppercase tracking-wider font-semibold opacity-90">
                  {isIndefiniteOff ? "OFF" : "PAUSED"}
                </span>
                <span className="truncate text-[11px] text-foreground">
                  {isIndefiniteOff
                    ? "Ads silenced"
                    : `Resumes in ~${formatTimeRemaining(remainingMs)}`}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResume}
                className="front-resume-btn"
                data-testid="extension-front-resume-btn"
              >
                {isIndefiniteOff ? "Turn on" : "Resume"}
              </button>
            </div>
          )}

          {/* Pausing is the most common thing people open the popup for, so it
              sits on the front screen, as in the real extension popup. */}
          {!isPaused && (
            <div className="popup-pause-row" data-testid="extension-front-pause">
              <label htmlFor={`${id ?? "extension"}-pause-duration`}>{AD_PAUSE_LABEL}</label>
              <select
                id={`${id ?? "extension"}-pause-duration`}
                value={pauseChoice}
                disabled={disabled}
                onChange={(e) => setPauseChoice(Number(e.target.value))}
                data-testid="extension-front-pause-duration"
              >
                {PAUSE_OPTIONS.map(({ minutes, label }) => (
                  <option key={minutes} value={minutes}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button secondary small"
                disabled={disabled}
                onClick={() => pauseFor(pauseChoice)}
                data-testid="extension-front-pause-apply"
              >
                Pause
              </button>
            </div>
          )}

          <div className="popup-balance">
            <span>YOUR VAULT</span>
            <strong className="mono" data-testid="extension-balance">
              {balanceMills == null ? "—" : money(balanceMills, 4)}
            </strong>
            {balanceMills == null ? (
              <Link to="/sign-in" data-testid="extension-payout-link" title="Sign in to see your balance">
                Sign in
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            ) : (
              <Link to="/payouts" data-testid="extension-payout-link" title="Open payouts">
                Payouts
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            )}
          </div>

          <div className="popup-mini-stats">
            <div>
              <Zap size={14} aria-hidden="true" />
              <b className="mono" data-testid="extension-views">
                {views ?? "—"}
              </b>
              <span>Verified views</span>
            </div>
            <div>
              <Clock3 size={14} aria-hidden="true" />
              <b className="mono">
                {seconds == null
                  ? "—"
                  : `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`}
              </b>
              <span>Time reclaimed</span>
            </div>
          </div>

          <div className="popup-expanded-controls">
            <ExtensionControls
              id="extension"
              settings={settings}
              onChange={onChange}
              disabled={disabled}
            />
          </div>

          <div className="popup-site">
            <span>Current site</span>
            <select
              aria-label="Preview AI site"
              data-testid="extension-site-select"
              value={site}
              disabled={disabled}
              onChange={(e) => onSiteChange?.(e.target.value)}
            >
              {platforms.map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
          </div>
        </>
      ) : (
        <div className="popup-settings" data-testid="extension-settings-view">
          {/* Accordion styled to the config section */}
          <div className="config-accordion-section">
            <button
              type="button"
              className="config-accordion-trigger"
              data-testid="extension-config-accordion"
              onClick={() => setConfigAccordionOpen(!configAccordionOpen)}
              aria-expanded={configAccordionOpen}
            >
              <div className="flex items-center gap-2">
                <Power
                  size={13}
                  aria-hidden="true"
                  className={
                    isIndefiniteOff
                      ? "text-[#f87171]"
                      : isTimedPause
                        ? "text-[#fbbf24]"
                        : "text-[#10b981]"
                  }
                />
                <span className="config-accordion-title">
                  {isIndefiniteOff
                    ? "Turned off · Click to configure"
                    : isTimedPause
                      ? `Paused · ${formatTimeRemaining(remainingMs)} left`
                      : "Pause or turn off ads"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`status-badge-mono ${
                    isIndefiniteOff ? "off" : isTimedPause ? "paused" : "active"
                  }`}
                >
                  {isIndefiniteOff ? "OFF" : isTimedPause ? "PAUSED" : "ACTIVE"}
                </span>
                <ChevronDown                  size={12} aria-hidden="true"
                  className={`power-chevron ${
                    configAccordionOpen ? "rotate-180" : ""
                  }`}
                />
              </div>
            </button>
            {configAccordionOpen && disableSection}
          </div>

          <div className="popup-sites-section">
            <div className="eyebrow">SITES</div>
            {platforms.map((label) => (
              <div className="popup-site-setting" key={label}>
                <span>{label}</span>
                <Switch
                  aria-label={`Show on ${label}`}
                  data-testid={`extension-platform-${label}`}
                  checked={settings.platforms.includes(label)}
                  disabled={disabled}
                  onCheckedChange={(on) =>
                    onChange({
                      platforms: on
                        ? [...settings.platforms, label]
                        : settings.platforms.filter((v) => v !== label),
                    })
                  }
                />
              </div>
            ))}
          </div>

          <div className="popup-privacy">
            <Check size={13} aria-hidden="true" />
            Prompts stay yours.
          </div>
        </div>
      )}

      <div className="popup-footer">
        <span>MEANTIME EXTENSION</span>
        <span className="mono">v0.1.0</span>
      </div>
    </section>
  );
}
