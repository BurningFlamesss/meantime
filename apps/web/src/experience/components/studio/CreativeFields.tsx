import { Type, AlignLeft, MousePointer2, Link2 } from "lucide-react";
import type { Creative } from "../AdBox";

const fields = [
  ["headline", "Headline", 70, Type],
  ["description", "Description", 140, AlignLeft],
  ["cta", "Call to action", 20, MousePointer2],
] as const;

type FieldKey = (typeof fields)[number][0];

export function CreativeFields({
  creative,
  onChange,
  link,
  onLinkChange,
}: {
  creative: Creative;
  onChange: (key: keyof Creative, value: string) => void;
  /** Destination URL lives on the campaign, not the creative variant. */
  link?: string;
  onLinkChange?: (value: string) => void;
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
          {key === ("description" as FieldKey) ? (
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
    </div>
  );
}
