import { useCallback, useEffect, useRef, useState } from "react";
import { requiredViewSec } from "@meantime/shared";
import { demoResponse, type DemoResponse } from "../chatResponses";
import type { Creative } from "../components/AdBox";

export interface ChatSettings {
  enabled: boolean;
  pausedUntil?: number | null;
  mode: "ads" | "insights";
  placement: "thinking_indicator" | "above_composer";
  display_mode: "wait_time_only" | "persist_until_5s";
  platforms: string[];
}

export type FlowResult =
  | "preview"
  | "insight"
  | "below_threshold"
  | "dismissed"
  | "paused"
  | "error"
  | null;

export interface ChatFlow {
  phase: "idle" | "starting" | "thinking" | "complete";
  elapsed: number;
  duration: number;
  aiDone: boolean;
  active: boolean;
  result: FlowResult;
  prompt: string;
  response: DemoResponse | null;
  kind: "ad" | "insight";
}

/**
 * One reading of the web pause state, matching the extension: a timed pause
 * lifts on its own when `pausedUntil` passes, whatever `enabled` says; with no
 * end time, `enabled: false` means off until turned back on.
 */
export function isPausedNow(settings: Pick<ChatSettings, "enabled" | "pausedUntil">, now = Date.now()): boolean {
  return settings.pausedUntil != null ? settings.pausedUntil > now : !settings.enabled;
}

const empty: ChatFlow = {
  phase: "idle",
  elapsed: 0,
  duration: 5,
  aiDone: false,
  active: true,
  result: null,
  prompt: "",
  response: null,
  kind: "ad",
};

/**
 * Web surfaces are previews: they mirror the extension's timing rules but never
 * start a paid view. Money only moves through the extension's leased view.
 */
export function useChatFlow({
  campaign,
  variantIndex = 0,
  settings,
  platform,
  responseSeconds = 6,
  onActivity,
  holdRef,
}: {
  campaign?: { duration_seconds: number; variants: Creative[] } | null;
  variantIndex?: number;
  settings: ChatSettings;
  platform: string;
  responseSeconds?: number;
  onActivity?: (running: boolean) => void;
  /**
   * True while the pointer is on the pill. As in the extension, a first token
   * under the cursor does not close the ad: the clock keeps running, and the
   * view completes if it reaches its duration before the pointer leaves.
   */
  holdRef?: { readonly current: boolean };
}) {
  const [flow, setFlow] = useState<ChatFlow>(empty);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const alive = useRef(true);
  const activity = useRef(onActivity);

  useEffect(() => {
    activity.current = onActivity;
  }, [onActivity]);

  const clear = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clear();
      activity.current?.(false);
    };
  }, []);

  const patch = useCallback((values: Partial<ChatFlow>) => {
    if (alive.current) setFlow((f) => ({ ...f, ...values }));
  }, []);

  const cancel = useCallback(
    (reason: FlowResult) => {
      clear();
      patch({ result: reason, phase: "complete" });
      activity.current?.(false);
    },
    [patch],
  );

  const start = (prompt: string) => {
    if (flow.phase === "thinking" || flow.phase === "starting" || !prompt.trim()) return;
    const duration = requiredViewSec(campaign?.duration_seconds);
    const active = !isPausedNow(settings) && settings.platforms.includes(platform);
    const kind = settings.mode === "insights" ? "insight" : "ad";
    const response = demoResponse(prompt);
    clear();
    setFlow({
      ...empty,
      phase: "thinking",
      prompt,
      response,
      duration,
      kind,
      active,
    });
    activity.current?.(true);
    const began = performance.now();
    timer.current = setInterval(() => {
      const elapsed = (performance.now() - began) / 1000;
      const aiDone = elapsed >= responseSeconds;
      patch({ elapsed, aiDone });
      const held = holdRef?.current === true;
      const short =
        kind === "ad" && settings.display_mode === "wait_time_only" && aiDone && elapsed < duration && !held;
      const reached = kind === "insight" ? aiDone : elapsed >= duration;
      if (short) {
        cancel("below_threshold");
        return;
      }
      if (!aiDone) return;
      if (!active) {
        cancel("paused");
        return;
      }
      if (reached) {
        clear();
        patch({ phase: "complete", result: kind === "insight" ? "insight" : "preview" });
        activity.current?.(false);
      }
    }, 80);
  };

  const reset = () => {
    clear();
    if (alive.current) setFlow(empty);
    activity.current?.(false);
  };

  const click = () => {
    // Preview surfaces never record clicks; only the extension reports them.
  };

  return {
    flow,
    start,
    cancel,
    click,
    reset,
    running: flow.phase === "thinking" || flow.phase === "starting",
  };
}
