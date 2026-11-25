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
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "../components/Brand";
import { ExtensionAdFrame } from "../components/ExtensionAdFrame";
import type { Creative } from "../components/AdBox";
import { ExtensionControls } from "./ExtensionControls";
import { ExtensionPopupCard } from "../components/ExtensionPopupCard";
import { useChatFlow, type ChatSettings } from "./useChatFlow";
import { money, useStore } from "../store";
import { defaultCreative } from "../content";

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
  onCreativeChange,
  previewAlways = false,
  showPopup = true,
  onActivity,
  responseSeconds = 6,
  compact = false,
}: {
  id?: string;
  platform?: string;
  campaign?: { duration_seconds: number; variants: Creative[] } | null;
  variantIndex?: number;
  settings?: Partial<ChatSettings>;
  onSettingsChange?: (values: Partial<ChatSettings>) => void;
  editable?: boolean;
  onCreativeChange?: (key: keyof Creative, value: string) => void;
  previewAlways?: boolean;
  showPopup?: boolean;
  onActivity?: (running: boolean) => void;
  responseSeconds?: number;
  compact?: boolean;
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
    onSettingsChange ? onSettingsChange(values) : setLocal((s) => ({ ...s, ...values }));

  const { flow, start, cancel, click, reset, running } = useChatFlow({
    campaign,
    variantIndex,
    settings,
    platform: currentPlatform,
    responseSeconds,
    onActivity,
  });

  const conversation = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (flow.aiDone && conversation.current) conversation.current.scrollTop = conversation.current.scrollHeight;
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

  const creative: Creative = campaign?.variants[variantIndex] ?? defaultCreative;
  const duration = flow.duration || campaign?.duration_seconds || 5;
  const hasPrompt = flow.phase !== "idle";
  const isPaused = !settings.enabled || (settings.pausedUntil != null && settings.pausedUntil > Date.now());
  const adActive = flow.active !== false && !isPaused && settings.platforms.includes(platform);
  const rejected = ["below_threshold", "dismissed", "paused", "error"].includes(flow.result ?? "");
  const adVisible =
    !previewDismissed &&
    adActive &&
    !rejected &&
    ((previewAlways && !hasPrompt) ||
      (hasPrompt &&
        flow.phase !== "starting" &&
        (!flow.aiDone || (settings.display_mode === "persist_until_5s" && flow.elapsed < duration))));
  const progress = hasPrompt ? Math.min(100, (flow.elapsed / duration) * 100) : 48;

  const ad = adVisible ? (
    settings.mode === "insights" ? (
      <div className="chat-insight" data-testid={`${id}-insight`}>
        <BookOpen size={18} />
        <div>
          <strong>The hidden memory cost of every token.</strong>
          <p>KV caches keep context close. Every token adds to the footprint.</p>
        </div>
      </div>
    ) : (
      <ExtensionAdFrame
        id={editable ? "composer-ad" : `${id}-ad`}
        label={false}
        creative={creative}
        progress={progress}
        onClose={() => {
          setPreviewDismissed(true);
          cancel("dismissed");
        }}
        onCta={() => {
          click();
          toast.info("Preview creative · the extension opens the real destination.");
        }}
      />
    )
  ) : null;

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || running) return;
    setPreviewDismissed(false);
    start(input);
    setInput("");
  };

  return (
    <div
      className={`chat-workspace ${compact ? "chat-compact" : ""} ${editable ? "chat-editable" : ""}`}
      data-testid={`${id}-workspace`}
    >
      <div className="chat-browser-bar">
        <div className="chat-browser-dots">
          <i />
          <i />
          <i />
        </div>
        <span>
          <Globe size={10} />
          {currentPlatform.toLowerCase()}.com
        </span>
        <span className="chat-browser-demo">SIMULATION</span>
        {showPopup && (
          <button
            className={popup ? "selected" : ""}
            data-testid={`${id}-extension-toggle`}
            title="Open MeanTime extension"
            onClick={() => setPopup(!popup)}
          >
            <Puzzle size={15} />
            <BrandMark />
          </button>
        )}
      </div>
      <div className="chat-app-top">
        <div>
          <PanelLeft size={16} />
          <strong>{currentPlatform}</strong>
          <span>Personal workspace</span>
        </div>
        <button
          title="New conversation"
          data-testid={`${id}-new-chat`}
          disabled={running}
          onClick={() => {
            reset();
            setPreviewDismissed(false);
          }}
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="chat-conversation" ref={conversation}>
        {!hasPrompt && !previewAlways ? (
          <div className="chat-welcome">
            <BrainCircuit size={31} />
            <h2>What’s on your mind?</h2>
            <p>A real feel for the in-between.</p>
            <div className="chat-starters">
              {["Explain APIs simply", "Plan a weekend project", "Why do LLMs need a cache?"].map((text, i) => (
                <button key={text} data-testid={`${id}-suggestion-${i}`} onClick={() => setInput(text)}>
                  {text}
                  <span>↗</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="chat-user-message" data-testid={`${id}-sent-prompt`}>
              <span>{flow.prompt || "How do I turn a big idea into something real?"}</span>
              <i>{state?.profile.initials ?? "AM"}</i>
            </div>
            {settings.placement === "thinking_indicator" && (
              <div className="chat-ad-under" data-testid={`${id}-under-prompt-slot`}>
                {ad}
              </div>
            )}
            <div className="chat-assistant-message">
              <BrainCircuit size={19} />
              <div>
                {!flow.aiDone ? (
                  <>
                    <span className="chat-thinking" data-testid={`${id}-thinking`}>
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
                    <span className="response-disclaimer">SIMULATED RESPONSE</span>
                    <h3>{flow.response?.heading}</h3>
                    <p>{flow.response?.body}</p>
                    <ol>
                      {flow.response?.points.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ol>
                    <button
                      title="Copy response"
                      data-testid={`${id}-copy-response`}
                      onClick={() =>
                        navigator.clipboard
                          .writeText(`${flow.response?.body}\n${flow.response?.points.join("\n")}`)
                          .then(() => toast.success("Response copied."))
                          .catch(() => toast.error("Clipboard unavailable."))
                      }
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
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
      {settings.placement === "above_composer" && (
        <div className="chat-ad-above" data-testid={`${id}-above-composer-slot`}>
          {ad}
        </div>
      )}
      {flow.result && (
        <div
          className={`chat-receipt ${rejected ? "unpaid" : ""}`}
          data-testid={`${id}-receipt`}
        >
          <span>
            {rejected ? (
              <Clock3 size={16} />
            ) : flow.result === "insight" ? (
              <BookOpen size={16} />
            ) : (
              <Check size={16} />
            )}
          </span>
          <div>
            <strong>
              {flow.result === "below_threshold"
                ? "A quick answer. No payout."
                : flow.result === "dismissed"
                  ? "Ad dismissed. No payout."
                  : flow.result === "insight"
                    ? "A little wiser."
                    : flow.result === "preview"
                      ? "Preview complete. Not billed."
                      : flow.result === "paused"
                        ? "MeanTime is paused."
                        : "Could not verify this view."}
            </strong>
            <small>
              {flow.result === "below_threshold"
                ? `${responseSeconds}s viewed · ${duration}s required`
                : "Preview only · the extension records real verifications"}
            </small>
          </div>
          <b className="mono" data-testid={`${id}-earned`}>
            $0.000
          </b>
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
            disabled={running || !input.trim()}
          >
            <ArrowUp size={17} />
          </button>
        </div>
      </form>
      <div className="chat-footnote">
        <span>
          {running
            ? flow.aiDone
              ? "Answer ready · completing your ad view"
              : "Thinking…"
            : "Creative preview · no billing"}
        </span>
        <span className="mono" data-testid={`${id}-view-progress`}>
          {running && adVisible ? (
            `${Math.min(duration, flow.elapsed).toFixed(1)} / ${duration}s`
          ) : (
            <>
              <Wallet size={10} />
              {money(state?.profile.balance_mills ?? 0, 3)}
            </>
          )}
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
            balanceMills={state?.profile.balance_mills ?? 0}
            views={state?.profile.views ?? 0}
            seconds={state?.profile.seconds ?? 0}
          />
        </aside>
      )}
    </div>
  );
}
