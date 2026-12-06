import {
  AlignStartVertical,
  PanelBottom,
  Hourglass,
  ShieldCheck,
  Zap,
  BookOpen,
  Check,
} from "lucide-react";
import { CONTENT_MODE_COPY, DISPLAY_MODE_COPY } from "@meantime/shared/pill";
import type { ChatSettings } from "./useChatFlow";

type Mode = "ads" | "insights";
type Placement = ChatSettings["placement"];
type DisplayMode = ChatSettings["display_mode"];

// Labels and descriptions come from @meantime/shared/pill so this preview,
// the real popup and the extension depiction page say the same thing.
const MODES: [Mode, typeof Zap][] = [
  ["ads", Zap],
  ["insights", BookOpen],
];

const PLACEMENTS: [Placement, string, typeof AlignStartVertical][] = [
  ["thinking_indicator", "Thinking bubble", AlignStartVertical],
  ["above_composer", "Above prompt box", PanelBottom],
];

const DISPLAY_MODES: [DisplayMode, typeof Hourglass][] = [
  ["persist_until_5s", ShieldCheck],
  ["wait_time_only", Hourglass],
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
        <span className="control-label">WHILE YOU WAIT</span>
        <div className="content-mode-tiles">
          {MODES.map(([mode, Icon]) => (
            <button
              title={CONTENT_MODE_COPY[mode].description}
              data-testid={`${id}-mode-${mode}`}
              key={mode}
              disabled={disabled}
              className={settings.mode === mode ? "selected" : ""}
              onClick={() => onChange({ mode })}
            >
              <Icon size={14} />
              {CONTENT_MODE_COPY[mode].label}
            </button>
          ))}
        </div>
      </div>
      {settings.mode === "ads" && (
        <div className="control-group">
          <span className="control-label">KEEP THE AD</span>
          <div className="display-mode-tiles">
            {DISPLAY_MODES.map(([display_mode, Icon]) => (
              <button
                title={DISPLAY_MODE_COPY[display_mode].description}
                key={display_mode}
                data-testid={`${id}-display-${display_mode}`}
                disabled={disabled}
                className={
                  settings.display_mode === display_mode ? "selected" : ""
                }
                onClick={() => onChange({ display_mode })}
              >
                <Icon size={16} />
                <span>{DISPLAY_MODE_COPY[display_mode].label}</span>
                {settings.display_mode === display_mode && <Check size={12} />}
              </button>
            ))}
          </div>
        </div>
      )}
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
    </div>
  );
}
