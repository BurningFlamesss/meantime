import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BrainCircuit,
  Puzzle,
  Plus,
  Paperclip,
  Check,
  Clock3,
  Wallet,
  PanelLeft,
  Globe,
  BookOpen,
  Copy,
  RotateCcw,
  Play,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "../components/Brand";
import {
  INSIGHT_BADGE_LABEL,
  INSIGHT_CLOSE_LABEL,
} from "@meantime/shared/pill";
import { ExtensionAdFrame } from "../components/ExtensionAdFrame";
import { InsightPill, type Creative } from "../components/AdBox";
import { ExtensionControls } from "./ExtensionControls";
import { ExtensionPopupCard } from "../components/ExtensionPopupCard";
import {
  isPausedNow,
  useChatFlow,
  type ChatSettings,
  type FlowResult,
} from "./useChatFlow";
import { STARTER_PROMPTS } from "../chatResponses";
import { money, useStore } from "../store";
import { defaultCreative } from "../content";
import { IS_DEV_MODE } from "../../lib/mode";

const defaults: ChatSettings = {
  enabled: true,
  mode: "ads",
  placement: "thinking_indicator",
  display_mode: "persist_until_5s",
  platforms: ["ChatGPT", "Claude", "Gemini", "DeepSeek", "Grok"],
};

export function ChatWorkspace({
  id = "chat",
  platform = "ChatGPT",
  campaign = null,
  variantIndex = 0,
  settings: provided,
  onSettingsChange,
  editable = false,
  previewAlways = false,
  showPopup = true,
  onActivity,
  responseSeconds = 6,
  compact = false,
  onResult,
  adTheme,
  runRequest = null,
}: {
  id?: string;
  platform?: string;
  campaign?: {
    duration_seconds: number;
    variants: Creative[];
    /** Campaign-level logo and destination, shared by every variant. */
    logo?: string | null;
    url?: string;
  } | null;
  variantIndex?: number;
  settings?: Partial<ChatSettings>;
  onSettingsChange?: (values: Partial<ChatSettings>) => void;
  editable?: boolean;
  previewAlways?: boolean;
  showPopup?: boolean;
  onActivity?: (running: boolean) => void;
  responseSeconds?: number;
  compact?: boolean;
  /** Called once per finished prompt, for the simulator's event log. */
  onResult?: (result: FlowResult, detail: ViewSummary) => void;
  /** Pill colour scheme; the extension picks one from the host page. */
  adTheme?: "light" | "dark";
  /** Sends `text` as a prompt whenever `nonce` changes (simulator scenarios). */
  runRequest?: { text: string; nonce: number } | null;
}) {
  const { state } = useStore();
  const [local, setLocal] = useState<ChatSettings>(defaults);
  const [currentPlatform, setCurrentPlatform] = useState(platform);
  useEffect(() => {
    setCurrentPlatform(platform);
  }, [platform]);
  const [input, setInput] = useState("Explain APIs like I’m five.");
  const [popup, setPopup] = useState(false);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const settings: ChatSettings = { ...defaults, ...(provided ?? local) };

  const change = (values: Partial<ChatSettings>) =>
    onSettingsChange
      ? onSettingsChange(values)
      : setLocal((s) => ({ ...s, ...values }));

  // Pointer on the pill: the first token does not close it (extension hover-hold).
  const holdRef = useRef(false);
  const { flow, start, cancel, click, reset, running } = useChatFlow({
    campaign,
    variantIndex,
    settings,
    platform: currentPlatform,
    responseSeconds,
    onActivity,
    holdRef,
  });

  // A timed pause ends by itself, popup open or not, as the extension's does.
  const pausedUntil = settings.pausedUntil ?? null;
  useEffect(() => {
    if (pausedUntil == null) return;
    const resume = () => change({ enabled: true, pausedUntil: null });
    const wait = pausedUntil - Date.now();
    if (wait <= 0) {
      resume();
      return;
    }
    const timer = setTimeout(resume, Math.min(wait + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
    // `change` is rebuilt every render; the end time is what matters.
  }, [pausedUntil]);

  const conversation = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (flow.aiDone && conversation.current)
      conversation.current.scrollTop = conversation.current.scrollHeight;
  }, [flow.aiDone]);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!popup) return;
    const handleDown = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        !(e.target as Element).closest(`[data-testid="${id}-extension-toggle"]`)
      ) {
        setPopup(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopup(false);
    };
    document.addEventListener("mousedown", handleDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [popup, id]);

  const variant = campaign?.variants[variantIndex];
  const creative: Creative = variant
    ? {
        ...variant,
        logo: variant.logo ?? campaign?.logo ?? null,
        url: variant.url ?? campaign?.url,
      }
    : defaultCreative;
  const duration = flow.duration || campaign?.duration_seconds || 5;
  const hasPrompt = flow.phase !== "idle";
  const isPaused = isPausedNow(settings);
  const adActive =
    flow.active !== false && !isPaused && settings.platforms.includes(platform);
  const rejected = ["below_threshold", "dismissed", "paused", "error"].includes(
    flow.result ?? "",
  );
  const adVisible =
    !previewDismissed &&
    adActive &&
    !rejected &&
    ((previewAlways && !hasPrompt) ||
      (hasPrompt &&
        flow.phase !== "starting" &&
        // Insights close on the first token. Ads stay until their duration in
        // "until the ad finishes"; in "only while thinking" the flow cancels a
        // short view on the first token unless the pointer is holding it.
        (!flow.aiDone || (flow.kind === "ad" && flow.elapsed < duration))));
  const progress = hasPrompt
    ? Math.min(100, (flow.elapsed / duration) * 100)
    : 48;

  const [notice, setNotice] = useState<ViewSummary | null>(null);
  const resultCallback = useRef(onResult);
  resultCallback.current = onResult;
  useEffect(() => {
    if (!flow.result) {
      setNotice(null);
      return;
    }
    const summary: ViewSummary = {
      result: flow.result,
      viewed: Math.min(flow.elapsed, duration),
      required: duration,
      kind: flow.kind,
    };
    setNotice(summary);
    resultCallback.current?.(flow.result, summary);
    const timer = setTimeout(() => setNotice(null), TOAST_MS);
    return () => clearTimeout(timer);
    // Fire once per result; elapsed/duration are read at that moment.
  }, [flow.result]);

  const pause = (minutes: number) => {
    // Negative values are "until restart" / "until turned back on"; the web has
    // no browser restart, so both stay off until the user resumes.
    change(
      minutes < 0
        ? { enabled: false, pausedUntil: null }
        : { enabled: false, pausedUntil: Date.now() + minutes * 60_000 },
    );
    holdRef.current = false;
    if (hasPrompt) cancel("paused");
  };

  const ad = adVisible ? (
    settings.mode === "insights" ? (
      <InsightPill
        id={`${id}-insight`}
        badge={INSIGHT_BADGE_LABEL}
        title="Every token has a memory cost"
        body="KV caches keep context close, so longer chats take more memory to answer."
        closeLabel={INSIGHT_CLOSE_LABEL}
        onClose={() => setPreviewDismissed(true)}
        theme={adTheme}
        placement={settings.placement}
      />
    ) : (
      <ExtensionAdFrame
        id={editable ? "composer-ad" : `${id}-ad`}
        creative={creative}
        progress={progress}
        theme={adTheme}
        placement={settings.placement}
        onPause={pause}
        onHoverChange={(hovering) => {
          holdRef.current = hovering;
        }}
        onClose={() => {
          holdRef.current = false;
          setPreviewDismissed(true);
          cancel("dismissed");
        }}
        onCta={() => {
          click();
          toast.info(
            "Preview creative · the extension opens the real destination.",
          );
        }}
      />
    )
  ) : null;

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || running) return;
    setPreviewDismissed(false);
    holdRef.current = false;
    start(input);
    setInput("");
  };

  // Scenario runs: a new nonce sends its prompt once, after the props it was
  // requested with (settings, duration, speed) have rendered.
  const lastRun = useRef(runRequest?.nonce ?? 0);
  useEffect(() => {
    if (!runRequest || runRequest.nonce === lastRun.current) return;
    lastRun.current = runRequest.nonce;
    if (running) return;
    setPreviewDismissed(false);
    holdRef.current = false;
    reset();
    start(runRequest.text);
    // Only the nonce triggers a run.
  }, [runRequest?.nonce]);

  return (
    <div
      className={`chat-workspace ${compact ? "chat-compact" : ""} ${editable ? "chat-editable" : ""}`}
      data-testid={`${id}-workspace`}
      data-platform={platformKey(currentPlatform)}
    >
      <div className="chat-browser-bar">
        <div className="chat-browser-dots">
          <i />
          <i />
          <i />
        </div>
        <span>
          <Globe size={10} aria-hidden="true" />
          {currentPlatform.toLowerCase()}.com
        </span>
        <span className="chat-browser-demo">
          {IS_DEV_MODE ? "SIMULATION · DEV" : "PREVIEW"}
        </span>
        {showPopup && (
          <button
            type="button"
            className={popup ? "selected" : ""}
            data-testid={`${id}-extension-toggle`}
            title={
              popup ? "Close MeanTime extension" : "Open MeanTime extension"
            }
            aria-label={
              popup ? "Close MeanTime extension" : "Open MeanTime extension"
            }
            aria-expanded={popup}
            onClick={() => setPopup(!popup)}
          >
            <Puzzle size={15} aria-hidden="true" />
            <BrandMark />
          </button>
        )}
      </div>
      <div className="chat-app-top">
        <div>
          <PanelLeft size={16} aria-hidden="true" />
          <strong>{currentPlatform}</strong>
          <span>Personal workspace</span>
        </div>
        <button
          type="button"
          title="New conversation"
          aria-label="New conversation"
          data-testid={`${id}-new-chat`}
          disabled={running}
          onClick={() => {
            reset();
            setPreviewDismissed(false);
          }}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="chat-conversation" ref={conversation}>
        {!hasPrompt && !previewAlways ? (
          <div className="chat-welcome">
            <BrainCircuit size={31} />
            <h2>What’s on your mind?</h2>
            <p>A real feel for the in-between.</p>
            <div className="chat-starters">
              {STARTER_PROMPTS.map((text, i) => (
                <button
                  key={text}
                  data-testid={`${id}-suggestion-${i}`}
                  onClick={() => setInput(text)}
                >
                  {text}
                  <span>↗</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div
              className="chat-user-message"
              data-testid={`${id}-sent-prompt`}
            >
              <span>
                {flow.prompt || "How do I turn a big idea into something real?"}
              </span>
              <i>{state?.profile.initials ?? "You"}</i>
            </div>
            {settings.placement === "thinking_indicator" && (
              <div
                className="chat-ad-under"
                data-testid={`${id}-under-prompt-slot`}
              >
                {ad}
              </div>
            )}
            <div className="chat-assistant-message">
              <BrainCircuit size={19} />
              <div>
                {!flow.aiDone ? (
                  <>
                    <span
                      className="chat-thinking"
                      data-testid={`${id}-thinking`}
                    >
                      <i />
                      {running ? "Thinking it through…" : "Thinking preview"}
                    </span>
                    <div className="chat-thinking-lines">
                      <i />
                      <i />
                    </div>
                  </>
                ) : (
                  <div className="chat-response" data-testid={`${id}-response`}>
                    <span className="response-disclaimer">
                      {IS_DEV_MODE ? "SIMULATED RESPONSE" : "SAMPLE ANSWER"}
                    </span>
                    <h3>{flow.response?.heading}</h3>
                    <p>{flow.response?.body}</p>
                    <ol>
                      {flow.response?.points.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ol>
                    <button
                      title="Copy response"
                      aria-label="Copy response"
                      data-testid={`${id}-copy-response`}
                      onClick={() =>
                        navigator.clipboard
                          .writeText(
                            `${flow.response?.body}\n${flow.response?.points.join("\n")}`,
                          )
                          .then(() => toast.success("Response copied."))
                          .catch(() => toast.error("Clipboard unavailable."))
                      }
                    >
                      <Copy size={13} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
        {/* Without the popup beside it (the studio preview, a narrow /extension)
            there is nowhere else to resume from, so the chat offers it. */}
        {isPaused && !showPopup && (
          <button
            className="chat-restore"
            data-testid={`${id}-resume-ads`}
            onClick={() => change({ enabled: true, pausedUntil: null })}
          >
            <Play size={12} aria-hidden="true" />
            {settings.pausedUntil != null
              ? `Ads paused until ${new Date(settings.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · Resume`
              : "Ads off · Turn back on"}
          </button>
        )}
        {previewDismissed && previewAlways && !running && (
          <button
            className="chat-restore"
            data-testid={`${id}-restore-ad`}
            onClick={() => setPreviewDismissed(false)}
          >
            <RotateCcw size={12} />
            Restore creative
          </button>
        )}
      </div>
      <div className="chat-toast-anchor">
        {notice && (
          <ViewToast
            id={id}
            summary={notice}
            onClose={() => setNotice(null)}
          />
        )}
      </div>
      {settings.placement === "above_composer" && (
        <div
          className="chat-ad-above"
          data-testid={`${id}-above-composer-slot`}
        >
          {ad}
        </div>
      )}
      <form className="chat-composer" onSubmit={submit}>
        <textarea
          data-testid={`${id}-prompt-input`}
          aria-label="Message the AI simulator"
          placeholder={`Message ${currentPlatform}…`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div>
          <span>
            <Paperclip size={14} />
            <span>Ask anything</span>
          </span>
          <button
            type="submit"
            data-testid={`${id}-send`}
            title="Send prompt"
            aria-label="Send prompt"
            disabled={running || !input.trim()}
          >
            <ArrowUp size={17} aria-hidden="true" />
          </button>
        </div>
      </form>
      <div className="chat-footnote">
        <span>
          {running
            ? flow.aiDone
              ? "Answer ready · completing your ad view"
              : "Thinking…"
            : IS_DEV_MODE
              ? "Creative preview · no billing"
              : "Text ads · always labelled"}
        </span>
        <span className="mono" data-testid={`${id}-view-progress`}>
          {running && adVisible ? (
            `${Math.min(duration, flow.elapsed).toFixed(1)} / ${duration}s`
          ) : state || IS_DEV_MODE ? (
            // Members see their real balance; guests only see a wallet in dev.
            <>
              <Wallet size={10} />
              {money(state?.profile.balance_mills ?? 0, 4)}
            </>
          ) : null}
        </span>
      </div>
      {showPopup && popup && (
        <aside
          className="chat-extension-popover"
          data-testid={`${id}-extension-popup`}
          ref={popoverRef}
        >
          <ExtensionPopupCard
            settings={settings}
            onChange={change}
            disabled={running}
            site={currentPlatform}
            onSiteChange={setCurrentPlatform}
            balanceMills={state ? state.profile.balance_mills : null}
            views={state ? state.profile.views : null}
            seconds={state ? state.profile.seconds : null}
          />
        </aside>
      )}
    </div>
  );
}

const TOAST_MS = 4200;

export interface ViewSummary {
  result: NonNullable<FlowResult>;
  /** Seconds the pill was on screen, capped at the requirement. */
  viewed: number;
  required: number;
  kind: "ad" | "insight";
}

/** Platform name → the `data-platform` key the colour schemes use. */
export function platformKey(platform: string): string {
  return platform.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const secs = (value: number) =>
  `${value.toFixed(value < 10 && value % 1 !== 0 ? 1 : 0)}s`;

/**
 * What the system did with the view, said the way a status line would. No
 * money: the extension never announces earnings on the host page either, so
 * the preview must not teach users to expect it.
 */
export function viewToastCopy(summary: ViewSummary): {
  title: string;
  detail: string;
  tone: "ok" | "muted" | "warn";
} {
  const { result, viewed, required } = summary;
  switch (result) {
    case "preview":
      return {
        title: "Ad view complete",
        detail: `${secs(required)} in view · counts as one view`,
        tone: "ok",
      };
    case "insight":
      return {
        title: "Insight shown",
        detail: "Closed when the answer arrived",
        tone: "ok",
      };
    case "below_threshold":
      return {
        title: "Answer arrived first",
        detail: `${secs(viewed)} of ${secs(required)} in view · not counted`,
        tone: "muted",
      };
    case "dismissed":
      return {
        title: "Ad dismissed",
        detail: "Closed early · not counted",
        tone: "muted",
      };
    case "paused":
      return {
        title: "No ad on this prompt",
        detail: "MeanTime is paused or off for this site",
        tone: "muted",
      };
    case "error":
      return {
        title: "View not verified",
        detail: "Nothing was counted",
        tone: "warn",
      };
  }
}

function ViewToast({
  id,
  summary,
  onClose,
}: {
  id: string;
  summary: ViewSummary;
  onClose: () => void;
}) {
  const { title, detail, tone } = viewToastCopy(summary);
  const Icon =
    tone === "warn" || tone === "muted"
      ? Clock3
      : summary.kind === "insight"
        ? BookOpen
        : Check;
  return (
    <div
      className={`chat-toast tone-${tone}`}
      role="status"
      aria-live="polite"
      data-testid={`${id}-toast`}
      data-result={summary.result}
    >
      <span className="chat-toast-icon">
        <Icon size={13} aria-hidden="true" />
      </span>
      <span className="chat-toast-text">
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      <button
        type="button"
        aria-label="Dismiss notice"
        title="Dismiss"
        onClick={onClose}
      >
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  );
}
