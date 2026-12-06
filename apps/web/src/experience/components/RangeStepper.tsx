import { useCallback, useEffect, useRef } from "react";
import type {
  InputHTMLAttributes,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { Minus, Plus } from "lucide-react";
import { NumberField, clampTo, decimalsOf, stepFrom } from "./NumberField";

type InputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "min" | "max" | "step" | "value" | "onChange"
>;

interface ExactEntry {
  prefix?: string;
  suffix?: string;
  /** Rounding for a typed value, finer than the slider's step: 0.01 keeps cents. */
  precision?: number;
  /** A typed value may go past the slider's ends, e.g. a daily cap above $1,000. */
  min?: number;
  max?: number;
}

interface RangeStepperProps extends InputProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** Spoken unit for the buttons' labels, e.g. "dollar" → "Decrease by 10 dollars". Optional. */
  unit?: string;
  /** Adds a box to type the exact figure in, beside the + button. */
  exact?: ExactEntry;
  "data-testid"?: string;
}

function snap(value: number, min: number, max: number, step: number): number {
  const steps = Math.round((value - min) / step);
  return clampTo(min + steps * step, min, max, decimalsOf(step));
}

const HOLD_DELAY_MS = 380;
const HOLD_REPEAT_MS = 70;

/**
 * A range slider with − and + buttons on either side. Dragging is too coarse
 * to land on an exact figure, so each button moves one step and repeats while
 * held; Shift moves ten steps. With `exact`, a typed box beside it takes any
 * figure in range. Every other prop (aria-label, data-testid, className,
 * disabled, id) goes to the <input>, so existing selectors and tests keep working.
 */
export function RangeStepper({
  value,
  min,
  max,
  step,
  onChange,
  unit,
  exact,
  className = "range",
  disabled,
  "data-testid": testId,
  ...inputProps
}: RangeStepperProps) {
  // The held button repeats from the latest value, not the one it was pressed at.
  const latest = useRef(value);
  latest.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  // A typed figure may sit outside the slider's ends; stepping back into range
  // from there clamps rather than refusing to move.
  const lower = Math.min(min, exact?.min ?? min);
  const upper = Math.max(max, exact?.max ?? max);

  const nudge = useCallback(
    (direction: 1 | -1, steps: number) => {
      // The grid stays anchored at the slider's start, so $1,500 typed into a
      // $10-step cap steps to $1,490 and $1,510.
      const next = stepFrom(latest.current, direction, lower, upper, step, steps, min);
      if (next === latest.current) return false;
      latest.current = next;
      onChange(next);
      return true;
    },
    [lower, min, onChange, step, upper],
  );

  const press = (direction: 1 | -1) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    // Mouse: primary button only. Keyboard activation arrives as a click instead.
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    stop();
    const steps = event.shiftKey ? 10 : 1;
    if (!nudge(direction, steps)) return;
    const repeat = () => {
      if (nudge(direction, steps)) timer.current = setTimeout(repeat, HOLD_REPEAT_MS);
      else stop();
    };
    timer.current = setTimeout(repeat, HOLD_DELAY_MS);
  };

  // Enter/Space on a focused button: one step, no repeat.
  const key = (direction: 1 | -1) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) nudge(direction, event.shiftKey ? 10 : 1);
  };

  const amount = `${step}${unit ? ` ${unit}${step === 1 ? "" : "s"}` : ""}`;
  const name = typeof inputProps["aria-label"] === "string" ? inputProps["aria-label"] : "";
  const label = name ? `${name}: ` : "";

  return (
    <div className="range-stepper" data-disabled={disabled ? "" : undefined}>
      <button
        type="button"
        className="range-step"
        aria-label={`${label}decrease by ${amount}`}
        title="Hold to repeat · Shift for ×10"
        disabled={disabled || value <= lower}
        onPointerDown={press(-1)}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onClick={key(-1)}
        data-testid={testId ? `${testId}-minus` : undefined}
      >
        <Minus size={13} aria-hidden="true" />
      </button>
      <input
        {...inputProps}
        data-testid={testId}
        className={className}
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        disabled={disabled}
        onChange={(e) => onChange(snap(Number(e.target.value), min, max, step))}
      />
      <button
        type="button"
        className="range-step"
        aria-label={`${label}increase by ${amount}`}
        title="Hold to repeat · Shift for ×10"
        disabled={disabled || value >= upper}
        onPointerDown={press(1)}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onClick={key(1)}
        data-testid={testId ? `${testId}-plus` : undefined}
      >
        <Plus size={13} aria-hidden="true" />
      </button>
      {exact && (
        <NumberField
          buttons={false}
          value={value}
          min={lower}
          max={upper}
          step={step}
          anchor={min}
          precision={exact.precision ?? step}
          prefix={exact.prefix}
          suffix={exact.suffix}
          disabled={disabled}
          onChange={onChange}
          aria-label={name ? `${name}, exact value` : "Exact value"}
          data-testid={testId ? `${testId}-exact` : undefined}
        />
      )}
    </div>
  );
}
