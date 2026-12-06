import { AdBox, type Creative } from "./AdBox";

/**
 * The slot the extension mounts into. The pill carries its own "Ad" label, so
 * the frame adds no chrome of its own: what renders here is what a user sees
 * on ChatGPT, Claude, Gemini, Grok or DeepSeek.
 */
export function ExtensionAdFrame({
  id = "extension-ad",
  creative,
  progress,
  onClose,
  onCta,
  onPause,
  onHoverChange,
  theme,
  placement,
}: {
  id?: string;
  creative?: Creative;
  progress?: number;
  onClose?: () => void;
  onCta?: () => void;
  onPause?: (minutes: number) => void;
  onHoverChange?: (hovering: boolean) => void;
  theme?: "light" | "dark";
  placement?: "preview" | "thinking_indicator" | "above_composer";
}) {
  return (
    <div className="extension-ad-frame" data-testid={`${id}-placement`}>
      <AdBox
        id={id}
        creative={creative}
        progress={progress}
        onClose={onClose}
        onCta={onCta}
        onPause={onPause}
        onHoverChange={onHoverChange}
        theme={theme}
        placement={placement}
      />
    </div>
  );
}
