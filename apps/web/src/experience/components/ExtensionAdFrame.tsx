import { Puzzle } from "lucide-react";
import { AdBox, type Creative } from "./AdBox";
import { BrandMark } from "./Brand";

export function ExtensionAdFrame({
  id = "extension-ad",
  label = true,
  creative,
  progress,
  onClose,
  onCta,
}: {
  id?: string;
  label?: boolean;
  creative?: Creative;
  progress?: number;
  onClose?: () => void;
  onCta?: () => void;
}) {
  return (
    <div className="extension-ad-frame" data-testid={`${id}-placement`}>
      {label && (
        <div className="extension-placement-label">
          <BrandMark />
          <span>meantime</span>
          <i />
          <Puzzle size={10} />
          <span>IN-PAGE EXTENSION</span>
        </div>
      )}
      <AdBox id={id} creative={creative} progress={progress} onClose={onClose} onCta={onCta} />
    </div>
  );
}
