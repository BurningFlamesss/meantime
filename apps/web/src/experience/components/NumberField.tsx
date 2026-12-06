import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { Minus, Plus } from "lucide-react";

/** Decimal places in a step, so 0.1 + 0.2 lands on 0.3 rather than 0.30000000000000004. */
export function decimalsOf(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

export function clampTo(value: number, min: number, max: number, decimals: number): number {
  return Number(Math.min(max, Math.max(min, value)).toFixed(decimals));
}

/**
 * The next point of a step grid anchored at `anchor` (default `min`), in one direction. A value
 * typed between two grid points moves to the neighbour on that side rather
 * than jumping a whole step past it, so − from $37 lands on $30, not $27.
 */
export function stepFrom(
  value: number,
  direction: 1 | -1,
  min: number,
  max: number,
  step: number,
  steps = 1,
  anchor = min,
): number {
  const decimals = decimalsOf(step);
  const position = (value - anchor) / step;
  // Absorbs float noise such as 2.9999999 steps, which is really on the grid.
  const nearest = Math.round(position);
  const onGrid = Math.abs(position - nearest) < 1e-6;
  // Off grid, the first step only reaches the neighbouring grid point.
  const first = onGrid ? nearest + direction : direction === 1 ? Math.ceil(position) : Math.floor(position);
  const target = first + direction * (steps - 1);
  return clampTo(anchor + target * step, min, max, decimals);
}

/**
 * Reads what people actually type into a money or count field: "$1,250",
 * "1 250", "12.5". Anything else is null, and the field reverts.
 */
export function parseTyped(text: string): number | null {
  const cleaned = text.replace(/[\s,$_]/g, "").replace(/[^\d.+-]/g, "");
  if (cleaned === "" || cleaned === "." || cleaned === "-") return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function display(value: number, decimals: number): string {
  return decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
}

interface NumberFieldProps {
  value: number;
  min: number;
  max: number;
  /** What −/+ and the arrow keys move by. Shift moves ten times as far. */
  step: number;
  /** Typed values round to this; defaults to `step`. 0.01 keeps cents. */
  precision?: number;
  /**
   * Where the −/+ grid starts; defaults to `min`. A total cap with a $1 floor
   * and a $100 step wants 700 → 800, not the 701 a grid from $1 gives.
   */
  anchor?: number;
  onChange: (value: number) => void;
  prefix?: string;
  suffix?: string;
  /** Without buttons the field is a plain typed box, as inside RangeStepper. */
  buttons?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label": string;
  "data-testid"?: string;
  /** Spoken unit for the buttons' labels, e.g. "dollar". */
  unit?: string;
}

/**
 * A typed number with optional − / + buttons. The text is a draft while the
 * field has focus and commits on Enter or blur, clamped and rounded, so a
 * half-typed "1," never reaches the form. Escape puts the last value back.
 */
export function NumberField({
  value,
  min,
  max,
  step,
  precision,
  anchor,
  onChange,
  prefix,
  suffix,
  buttons = true,
  disabled,
  id,
  className,
  unit,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: NumberFieldProps) {
  const decimals = decimalsOf(precision ?? step);
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // A value changed elsewhere (slider, preset) replaces a stale draft only
  // when the field is not being typed in.
  useEffect(() => {
    if (document.activeElement !== input.current) setDraft(null);
  }, [value]);

  const commit = (text: string) => {
    setDraft(null);
    const typed = parseTyped(text);
    if (typed === null) return;
    const next = clampTo(typed, min, max, decimals);
    if (next !== value) onChange(next);
  };

  const nudge = (direction: 1 | -1, steps: number) => {
    const base = draft === null ? value : (parseTyped(draft) ?? value);
    const next = stepFrom(base, direction, min, max, step, steps, anchor ?? min);
    setDraft(null);
    if (next !== value) onChange(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(event.currentTarget.value);
    } else if (event.key === "Escape") {
      if (draft !== null) {
        // Keep Escape from also closing a surrounding dialog when it only cancels typing.
        event.stopPropagation();
        setDraft(null);
      }
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      nudge(event.key === "ArrowUp" ? 1 : -1, event.shiftKey ? 10 : 1);
    }
  };

  const click = (direction: 1 | -1) => (event: ReactMouseEvent<HTMLButtonElement>) =>
    nudge(direction, event.shiftKey ? 10 : 1);

  const amount = `${step}${unit ? ` ${unit}${step === 1 ? "" : "s"}` : ""}`;
  const shown = draft ?? display(value, decimals);
  const classes = ["number-field", buttons ? "" : "number-field-bare", className ?? ""].filter(Boolean).join(" ");

  return (
    <div className={classes} data-disabled={disabled ? "" : undefined}>
      {buttons && (
        <button
          type="button"
          className="range-step"
          aria-label={`${ariaLabel}: decrease by ${amount}`}
          title="Shift-click for ×10"
          disabled={disabled || value <= min}
          onClick={click(-1)}
          data-testid={testId ? `${testId}-minus` : undefined}
        >
          <Minus size={13} aria-hidden="true" />
        </button>
      )}
      <label className="number-field-box">
        {prefix && (
          <span className="number-field-affix mono" aria-hidden="true">
            {prefix}
          </span>
        )}
        <input
          ref={input}
          id={id}
          type="text"
          inputMode={decimals > 0 ? "decimal" : "numeric"}
          autoComplete="off"
          spellCheck={false}
          className="mono"
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          role="spinbutton"
          disabled={disabled}
          value={shown}
          size={Math.max(3, display(max, decimals).length)}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => {
            if (draft !== null) commit(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
          data-testid={testId}
        />
        {suffix && (
          <span className="number-field-affix mono" aria-hidden="true">
            {suffix}
          </span>
        )}
      </label>
      {buttons && (
        <button
          type="button"
          className="range-step"
          aria-label={`${ariaLabel}: increase by ${amount}`}
          title="Shift-click for ×10"
          disabled={disabled || value >= max}
          onClick={click(1)}
          data-testid={testId ? `${testId}-plus` : undefined}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
