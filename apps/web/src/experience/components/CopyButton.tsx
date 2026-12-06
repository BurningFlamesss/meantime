import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

const COPIED_MS = 1600;

/**
 * Copies one value and says so in place: the icon turns to a check for a
 * moment and a polite live region reads "Copied" out. A failed copy says to
 * select the text by hand, since the value stays on screen beside the button.
 */
export function CopyButton({
  value,
  label,
  size = 14,
  className = "icon-button copy-button",
  "data-testid": testId,
}: {
  value: string;
  /** What is copied, for the button's name: "reference" → "Copy reference". */
  label: string;
  size?: number;
  className?: string;
  "data-testid"?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch {
      ok = false;
    }
    setState(ok ? "copied" : "failed");
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_MS);
  };

  return (
    <button
      type="button"
      className={className}
      title={state === "failed" ? "Copy failed. Select it by hand." : `Copy ${label}`}
      aria-label={`Copy ${label}`}
      data-state={state}
      onClick={() => void copy()}
      data-testid={testId}
    >
      {state === "copied" ? <Check size={size} aria-hidden="true" /> : <Copy size={size} aria-hidden="true" />}
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </button>
  );
}
