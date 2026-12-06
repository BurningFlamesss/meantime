import { useEffect, useRef, useState } from "react";
import { AD_COPY_LIMITS } from "@meantime/shared/constants";
import {
  AD_BADGE_LABEL,
  AD_CLOSE_LABEL,
  AD_PAUSE_LABEL,
  PAUSE_OPTIONS,
  adMonogram,
  isSafeLogoSrc,
} from "@meantime/shared/pill";
import { defaultCreative } from "../content";
import { useColorMode } from "../../lib/theme";

export interface Creative {
  headline: string;
  description: string;
  cta: string;
  /** Campaign logo (validated data URL); null/absent shows the monogram. */
  logo?: string | null;
  /** Destination URL; its host supplies the monogram letter. */
  url?: string;
}

export type CopyKey = "headline" | "description" | "cta";

/** Same rule as the extension's createLogoTile: raster data URL or monogram. */
export function LogoTile({ logo, url }: { logo?: string | null; url?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logo]);
  const showImage = isSafeLogoSrc(logo) && !failed;
  return (
    <span className="mt-logo" aria-hidden="true">
      {showImage ? (
        <img src={logo} alt="" draggable={false} decoding="async" onError={() => setFailed(true)} />
      ) : (
        adMonogram(url ?? "")
      )}
    </span>
  );
}

/**
 * The ad pill as the extension draws it on ChatGPT, Claude, Gemini, Grok and
 * DeepSeek: same `mt-*` markup, same stylesheet (PILL_CSS, injected in the root
 * route), same labels and pause list. Only the data and callbacks differ: here
 * nothing is leased, so nothing is paid.
 */
export function AdBox({
  creative = defaultCreative,
  progress = 72,
  onClose,
  onCta,
  onPause,
  onHoverChange,
  editable = false,
  onChange,
  id = "ad",
  theme: themeProp,
  placement = "preview",
}: {
  creative?: Creative;
  progress?: number;
  onClose?: () => void;
  onCta?: () => void;
  /** Minutes from PAUSE_OPTIONS; negative values are the shared sentinels. */
  onPause?: (minutes: number) => void;
  /** Mirrors the extension's hover-hold: a pointer on the pill keeps it open. */
  onHoverChange?: (hovering: boolean) => void;
  editable?: boolean;
  onChange?: (key: CopyKey, value: string) => void;
  id?: string;
  theme?: "light" | "dark";
  placement?: "preview" | "thinking_indicator" | "above_composer";
}) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // A host page's own theme when one is simulated, otherwise the site's.
  const [siteMode] = useColorMode();
  const theme = themeProp ?? siteMode;
  const [menuUp, setMenuUp] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    if (!menuOpen && wrap.current) {
      // Same rule as the extension: open toward whichever side has room.
      const rect = wrap.current.getBoundingClientRect();
      setMenuUp(window.innerHeight - rect.bottom < 240 && rect.top > window.innerHeight - rect.bottom);
    }
    setMenuOpen((open) => !open);
  };

  const input = (key: CopyKey, max: number) => (
    <input
      data-testid={`${id}-${key}-input`}
      aria-label={key}
      value={creative[key]}
      maxLength={max}
      size={key === "cta" ? Math.max(4, creative.cta.length) : undefined}
      onChange={(e) => onChange?.(key, e.target.value)}
    />
  );

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      ref={wrap}
      className="mt-wrap"
      data-testid={`${id}-box`}
      role="complementary"
      aria-label="Sponsored message"
      data-theme={theme}
      data-placement={placement}
      data-menu={menuUp ? "up" : undefined}
      data-editable={editable ? "" : undefined}
      onPointerEnter={() => onHoverChange?.(true)}
      onPointerLeave={() => onHoverChange?.(false)}
    >
      <LogoTile logo={creative.logo} url={creative.url} />
      <div className="mt-main">
        <p className="mt-headline">
          <span className="mt-badge" aria-hidden="true">
            {AD_BADGE_LABEL}
          </span>
          {editable ? (
            <span className="mt-headline-text">{input("headline", AD_COPY_LIMITS.HEADLINE_MAX)}</span>
          ) : (
            <span className="mt-headline-text" title={creative.headline} data-testid={`${id}-headline`}>
              {creative.headline}
            </span>
          )}
        </p>
        {editable ? (
          <p className="mt-body">{input("description", AD_COPY_LIMITS.BODY_MAX)}</p>
        ) : (
          <p className="mt-body" title={creative.description} data-testid={`${id}-description`}>
            {creative.description}
          </p>
        )}
      </div>
      {editable ? (
        <span className="mt-cta">{input("cta", AD_COPY_LIMITS.CTA_MAX)}</span>
      ) : (
        <button type="button" className="mt-cta" data-testid={`${id}-cta-button`} onClick={onCta}>
          {creative.cta}
        </button>
      )}
      <div className="mt-controls">
        {onPause && (
          <button
            type="button"
            className="mt-icon-btn"
            title={AD_PAUSE_LABEL}
            aria-label={AD_PAUSE_LABEL}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid={`${id}-pause`}
            onClick={toggleMenu}
          >
            ⏸
          </button>
        )}
        <button
          type="button"
          className="mt-icon-btn"
          title={AD_CLOSE_LABEL}
          aria-label={AD_CLOSE_LABEL}
          data-testid={`${id}-dismiss`}
          onClick={onClose}
        >
          ×
        </button>
        {onPause && (
          <div className="mt-menu" role="menu" hidden={!menuOpen}>
            <div className="mt-menu-title">{AD_PAUSE_LABEL}</div>
            {PAUSE_OPTIONS.map((option) => (
              <button
                key={option.minutes}
                type="button"
                role="menuitem"
                className="mt-menu-item"
                data-testid={`${id}-pause-${option.minutes}`}
                onClick={() => {
                  setMenuOpen(false);
                  onPause(option.minutes);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        className="mt-progress"
        role="progressbar"
        aria-label="View progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
      >
        <span className="mt-progress-fill" style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

/** The insight pill: the ad pill's shell with a "Tip" badge and no timer. */
export function InsightPill({
  id,
  title,
  body,
  badge,
  closeLabel,
  onClose,
  theme: themeProp,
  placement = "preview",
}: {
  id: string;
  title: string;
  body: string;
  badge: string;
  closeLabel: string;
  onClose?: () => void;
  theme?: "light" | "dark";
  placement?: "preview" | "thinking_indicator" | "above_composer";
}) {
  const [siteMode] = useColorMode();
  const theme = themeProp ?? siteMode;
  return (
    <div
      className="mt-wrap"
      data-kind="insight"
      data-testid={id}
      role="complementary"
      aria-label="Tip"
      data-theme={theme}
      data-placement={placement}
    >
      <span className="mt-logo" aria-hidden="true">
        ✦
      </span>
      <div className="mt-main">
        <p className="mt-headline">
          <span className="mt-badge" aria-hidden="true">
            {badge}
          </span>
          <span className="mt-headline-text" title={title}>
            {title}
          </span>
        </p>
        <p className="mt-body">{body}</p>
      </div>
      <div className="mt-controls">
        <button
          type="button"
          className="mt-icon-btn"
          title={closeLabel}
          aria-label={closeLabel}
          data-testid={`${id}-dismiss`}
          onClick={onClose}
        >
          ×
        </button>
      </div>
    </div>
  );
}
