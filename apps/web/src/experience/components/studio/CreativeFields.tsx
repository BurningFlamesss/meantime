import { Type, AlignLeft, MousePointer2 } from "lucide-react";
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
}: {
  creative: Creative;
  onChange: (key: keyof Creative, value: string) => void;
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
    </div>
  );
}
