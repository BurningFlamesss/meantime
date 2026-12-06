import { useRef, useState } from "react";
import { Type, AlignLeft, MousePointer2, Link2, ImageUp, Trash2 } from "lucide-react";
import { AD_COPY_LIMITS, AD_LOGO } from "@meantime/shared/constants";
import { encodeSquareImage } from "../../../lib/square-image";
import { LogoTile, type CopyKey, type Creative } from "../AdBox";

const fields = [
  ["headline", "Headline", AD_COPY_LIMITS.HEADLINE_MAX, Type],
  ["description", "Description", AD_COPY_LIMITS.BODY_MAX, AlignLeft],
  ["cta", "Call to action", AD_COPY_LIMITS.CTA_MAX, MousePointer2],
] as const;

/** Ad logos share the square-image encoder with profile pictures. */
export function encodeLogo(file: File): Promise<string> {
  return encodeSquareImage(file, "logo");
}

export function LogoField({
  logo,
  url,
  onLogoChange,
}: {
  logo: string | null | undefined;
  url?: string;
  onLogoChange: (logo: string | null) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onLogoChange(await encodeLogo(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "That image could not be used.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="logo-field" data-testid="visual-logo">
      <div className="logo-field-preview">
        <LogoTile logo={logo} url={url} />
      </div>
      <div className="logo-field-body">
        <span className="logo-field-label">
          <ImageUp size={13} /> Logo <small className="mono">OPTIONAL</small>
        </span>
        <small className="logo-field-hint">
          PNG, JPEG, or WebP. Cropped to a square and shrunk to {AD_LOGO.SIZE_PX}px. Without one, the ad
          shows your link’s first letter.
        </small>
        {error && (
          <small className="logo-field-error" role="alert" data-testid="visual-logo-error">
            {error}
          </small>
        )}
      </div>
      <div className="logo-field-actions">
        <input
          ref={input}
          type="file"
          accept={AD_LOGO.TYPES.join(",")}
          hidden
          data-testid="visual-logo-input"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <button type="button" className="button small" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Processing…" : logo ? "Replace" : "Upload"}
        </button>
        {logo && (
          <button
            type="button"
            className="logo-field-remove"
            aria-label="Remove logo"
            data-testid="visual-logo-remove"
            onClick={() => {
              setError("");
              onLogoChange(null);
            }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export function CreativeFields({
  creative,
  onChange,
  link,
  onLinkChange,
  logo,
  onLogoChange,
}: {
  creative: Creative;
  onChange: (key: CopyKey, value: string) => void;
  /** Destination URL lives on the campaign, not the creative variant. */
  link?: string;
  onLinkChange?: (value: string) => void;
  /** The logo is campaign-wide too: every A/B variant shows the same one. */
  logo?: string | null;
  onLogoChange?: (logo: string | null) => void;
}) {
  return (
    <div className="visual-creative-form" data-testid="visual-creative-form">
      {fields.map(([key, label, max, Icon]) => (
        <label key={key}>
          <div>
            <span>
              <Icon size={13} />
              {label}
            </span>
            <small className="mono" data-testid={`visual-${key}-count`}>
              {creative[key].length}/{max}
            </small>
          </div>
          {key === "description" ? (
            <textarea
              data-testid={`visual-${key}`}
              value={creative[key]}
              onChange={(e) => onChange(key, e.target.value)}
              maxLength={max}
              rows={2}
            />
          ) : (
            <input
              data-testid={`visual-${key}`}
              value={creative[key]}
              onChange={(e) => onChange(key, e.target.value)}
              maxLength={max}
            />
          )}
        </label>
      ))}
      {onLinkChange && (
        <label>
          <div>
            <span>
              <Link2 size={13} />
              Link
            </span>
            <small className="mono" data-testid="visual-link-count">
              {(link ?? "").length}/512
            </small>
          </div>
          <input
            type="url"
            inputMode="url"
            placeholder="https://example.com"
            data-testid="visual-link"
            value={link ?? ""}
            onChange={(e) => onLinkChange(e.target.value)}
            maxLength={512}
          />
        </label>
      )}
      {onLogoChange && <LogoField logo={logo} url={link ?? creative.url} onLogoChange={onLogoChange} />}
    </div>
  );
}
