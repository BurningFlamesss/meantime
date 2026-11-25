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
import { platforms } from "../content";
import type { ChatSettings } from "../chat/useChatFlow";

export interface ExtensionPopupCardProps {
  settings: ChatSettings;
  onChange: (settings: Partial<ChatSettings>) => void;
  disabled?: boolean;
  site?: string;
  onSiteChange?: (site: string) => void;
  balanceMills?: number;
  views?: number;
  seconds?: number;
  id?: string;
}

const DURATION_OPTIONS = [
  { label: "5min", ms: 5 * 60 * 1000 },
  { label: "10min", ms: 10 * 60 * 1000 },
  { label: "30min", ms: 30 * 60 * 1000 },
  { label: "1hour", ms: 60 * 60 * 1000 },
  { label: "2hour", ms: 120 * 60 * 1000 },
] as const;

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
  const [configAccordionOpen, setConfigAccordionOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(15);
  const [now, setNow] = useState(Date.now());

  // 1-second ticker for countdown
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pausedUntil = settings.pausedUntil ?? null;
  const isIndefiniteOff = !settings.enabled && !pausedUntil;
  const isTimedPause = Boolean(pausedUntil && pausedUntil > now);
  const isPaused = isIndefiniteOff || isTimedPause;
  const remainingMs = pausedUntil ? Math.max(0, pausedUntil - now) : 0;

  // Auto-enable after pause duration has passed from moment of setting
  useEffect(() => {
    if (pausedUntil && now >= pausedUntil && !settings.enabled) {
      onChange({ enabled: true, pausedUntil: null });
    }
  }, [now, pausedUntil, settings.enabled, onChange]);

  const addPauseDuration = (durationMs: number) => {
    const currentNow = Date.now();
    // Stackable: if already paused until a future timestamp, add to that timestamp; otherwise add to current time
    const base =
      pausedUntil && pausedUntil > currentNow ? pausedUntil : currentNow;
    const newPausedUntil = base + durationMs;
    onChange({
      enabled: false,
      pausedUntil: newPausedUntil,
    });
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
    <div className="popup-disable-panel" data-testid="extension-disable-section">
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
                  ? `Resumes in ~${formatTimeRemaining(remainingMs)} (stackable)`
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

      <div className="disable-options-title">
        {isTimedPause ? "Add pause time (stackable)" : "Disable for"}
      </div>

      <div className="disable-options-grid">
        {DURATION_OPTIONS.map(({ label, ms }) => (
          <button
            key={label}
            type="button"
            className="disable-duration-btn"
            data-testid={`extension-disable-${label}`}
            disabled={disabled}
            onClick={() => addPauseDuration(ms)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`disable-duration-btn ${showCustom ? "active" : ""}`}
          data-testid="extension-disable-custom"
          disabled={disabled}
          onClick={() => setShowCustom(!showCustom)}
        >
          custom
        </button>
      </div>

      {showCustom && (
        <form
          className="disable-custom-row full-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (customMinutes > 0) {
              addPauseDuration(customMinutes * 60 * 1000);
              setShowCustom(false);
            }
          }}
        >
          <div className="custom-input-field">
            <input
              type="number"
              min={1}
              max={1440}
              value={customMinutes}
              onChange={(e) =>
                setCustomMinutes(Math.max(1, Number(e.target.value)))
              }
              className="disable-custom-input"
              aria-label="Custom pause minutes"
              data-testid="extension-custom-minutes-input"
            />
            <span className="custom-unit-label">min</span>
          </div>
          <button
            type="submit"
            className="disable-custom-apply"
            disabled={disabled}
            data-testid="extension-custom-apply-btn"
          >
            Apply
          </button>
        </form>
      )}

      {/* Turn off option to prevent extension deletion */}
      <div className="disable-turn-off-row">
        <button
          type="button"
          className={`disable-turn-off-btn ${isIndefiniteOff ? "active" : ""}`}
          data-testid="extension-turn-off-btn"
          disabled={disabled}
          onClick={isIndefiniteOff ? handleResume : handleTurnOff}
        >
          <Power size={11} />
          <span>{isIndefiniteOff ? "Turn back on" : "Turn off (until turned on)"}</span>
        </button>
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
            title={tab === "overview" ? "Configuration & supported sites" : "Overview"}
            data-testid="extension-settings-toggle"
            className={`popup-icon-btn ${tab === "settings" ? "active" : ""}`}
            onClick={() => setTab(tab === "overview" ? "settings" : "overview")}
          >
            <Settings2 size={16} />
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
                <span className="mono text-[8px] uppercase tracking-wider font-semibold opacity-90">
                  {isIndefiniteOff ? "OFF" : "PAUSED"}
                </span>
                <span className="truncate text-[10px] text-foreground">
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

          <div className="popup-balance">
            <span>YOUR VAULT</span>
            <strong className="mono" data-testid="extension-balance">
              {money(balanceMills, 3)}
            </strong>
            <Link to="/payouts" data-testid="extension-payout-link">
              Payouts
              <ArrowUpRight size={12} />
            </Link>
          </div>

          <div className="popup-mini-stats">
            <div>
              <Zap size={14} />
              <b className="mono" data-testid="extension-views">
                {views}
              </b>
              <span>Verified views</span>
            </div>
            <div>
              <Clock3 size={14} />
              <b className="mono">
                {Math.floor(seconds / 3600)}h {Math.floor((seconds % 3600) / 60)}m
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
                      : "Pause or turn off extension"}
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
                <ChevronDown
                  size={12}
                  className={`power-chevron ${
                    configAccordionOpen ? "rotate-180" : ""
                  }`}
                />
              </div>
            </button>
            {configAccordionOpen && disableSection}
          </div>

          <div className="popup-sites-section">
            <div className="eyebrow">SUPPORTED SITES</div>
            {platforms.map((label) => (
              <div className="popup-site-setting" key={label}>
                <span>{label}</span>
                <Switch
                  aria-label={`Enable ${label}`}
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
            <Check size={13} />
            Prompts stay yours.
          </div>
        </div>
      )}

      <div className="popup-footer">
        <span>EXTENSION PREVIEW</span>
        <span className="mono">v1.1</span>
      </div>
    </section>
  );
}
