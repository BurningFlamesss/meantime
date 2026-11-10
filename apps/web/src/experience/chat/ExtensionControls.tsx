import {
  AlignStartVertical,
  PanelBottom,
  Hourglass,
  ShieldCheck,
  Zap,
  BookOpen,
  Check,
} from "lucide-react";
import type { ChatSettings } from "./useChatFlow";

type Mode = "ads" | "insights";
type Placement = ChatSettings["placement"];
type DisplayMode = ChatSettings["display_mode"];

const MODES: [Mode, string, typeof Zap][] = [
  ["ads", "Ads + insights", Zap],
  ["insights", "Insights only", BookOpen],
];

const PLACEMENTS: [Placement, string, typeof AlignStartVertical][] = [
  ["thinking_indicator", "Under prompt", AlignStartVertical],
  ["above_composer", "Above composer", PanelBottom],
];

const DISPLAY_MODES: [DisplayMode, string, typeof Hourglass, string][] = [
  [
    "wait_time_only",
    "Wait only",
    Hourglass,
    "Ends when the AI responds. A shorter wait than the campaign duration earns no payout.",
  ],
  [
    "persist_until_5s",
    "Guaranteed view",
    ShieldCheck,
    "Keeps the ad until the campaign duration, default 5s. Dismissing or hiding the page still cancels eligibility.",
  ],
];

export function ExtensionControls({
  settings,
  onChange,
  disabled = false,
  id = "extension",
}: {
  settings: ChatSettings;
  onChange: (values: Partial<ChatSettings>) => void;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <div className="extension-visual-controls">
      <div className="control-group">
        <span className="control-label">CONTENT</span>
        <div className="content-mode-tiles">
          {MODES.map(([mode, label, Icon]) => (
            <button
              data-testid={`${id}-mode-${mode}`}
              key={mode}
              disabled={disabled}
              className={settings.mode === mode ? "selected" : ""}
              onClick={() => onChange({ mode })}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="control-group">
        <span className="control-label">PLACEMENT</span>
        <div className="placement-tiles">
          {PLACEMENTS.map(([placement, label, Icon]) => (
            <button
              key={placement}
              data-testid={`${id}-placement-${placement}`}
              disabled={disabled}
              className={settings.placement === placement ? "selected" : ""}
              onClick={() => onChange({ placement })}
            >
              <div className={`placement-diagram ${placement}`}>
                <i />
                <b />
                <em />
              </div>
              <span>
                <Icon size={12} />
                {label}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="control-group">
        <span className="control-label">DISPLAY MODE</span>
        <div className="display-mode-tiles">
          {DISPLAY_MODES.map(([display_mode, label, Icon, title]) => (
            <button
              title={title}
              key={display_mode}
              data-testid={`${id}-display-${display_mode}`}
              disabled={disabled}
              className={settings.display_mode === display_mode ? "selected" : ""}
              onClick={() => onChange({ display_mode })}
            >
              <Icon size={16} />
              <span>{label}</span>
              {settings.display_mode === display_mode && <Check size={12} />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
