import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { useStore } from "../store";

/**
 * Site-wide keyboard shortcuts, GitHub-style "g then x" sequences.
 *
 * They are chosen not to collide with the browser: no Ctrl/Cmd/Alt chords
 * (those belong to the browser and OS), no "/" or "'" (Firefox Quick Find),
 * no F-keys, and nothing fires while focus is in a field, a menu or a dialog.
 * Unrecognised keys pass through untouched; only a completed sequence calls
 * preventDefault.
 */
// `member` pages redirect a guest to sign-in, so guests are not offered them.
const GO_TO = [
  ["h", "/", "Home", false],
  ["d", "/dashboard", "Overview", true],
  ["e", "/extension", "Extension preview", false],
  ["s", "/simulator", "Simulator", false],
  ["i", "/insights", "Daily insights", false],
  ["r", "/rewards", "Rewards", false],
  ["p", "/payouts", "Payouts", true],
  ["f", "/referrals", "Referrals", true],
  ["a", "/advertiser", "Advertiser studio", false],
] as const;

const SEQUENCE_WINDOW_MS = 1200;

/** True when a key press belongs to whatever has focus, not to the page. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest("input, textarea, select, [contenteditable='true']")) return true;
  // Menus, listboxes and dialogs own their own letter keys (typeahead).
  return Boolean(target.closest("[role='menu'], [role='listbox'], [role='dialog'], [role='combobox']"));
}

export function KeyboardShortcuts() {
  const navigate = useNavigate();
  const { signedIn } = useStore();
  const [open, setOpen] = useState(false);
  const shortcuts = useMemo(
    () => GO_TO.filter(([, , , member]) => signedIn || !member),
    [signedIn],
  );
  const pendingG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      if (e.key === "?") {
        e.preventDefault();
        pendingG.current = 0;
        setOpen(true);
        return;
      }
      if (e.shiftKey) return;

      const key = e.key.toLowerCase();
      const now = performance.now();
      if (pendingG.current && now - pendingG.current <= SEQUENCE_WINDOW_MS) {
        pendingG.current = 0;
        const match = shortcuts.find(([k]) => k === key);
        if (match) {
          e.preventDefault();
          void navigate({ to: match[1] });
        }
        return;
      }
      pendingG.current = key === "g" ? now : 0;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, shortcuts]);

  return (
    <>
      <button
        type="button"
        className="footer-shortcuts"
        data-testid="shortcuts-open"
        aria-keyshortcuts="Shift+?"
        aria-haspopup="dialog"
        title="Keyboard shortcuts (press ?)"
        onClick={() => setOpen(true)}
      >
        <Keyboard size={13} aria-hidden="true" />
        Keyboard shortcuts
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="shortcuts-dialog" data-testid="shortcuts-dialog">
          <DialogTitle className="shortcuts-title">Keyboard shortcuts</DialogTitle>
          <DialogDescription className="shortcuts-lede">
            Press <kbd>g</kbd>, then a letter, to jump to a page. Shortcuts pause while you type
            in a field, and never use Ctrl, Cmd or Alt, so your browser&rsquo;s own keys keep working.
          </DialogDescription>
          <dl className="shortcuts-list">
            {shortcuts.map(([key, , label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <kbd>g</kbd>
                  <span className="shortcuts-note">then</span>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
            <div>
              <dt>Show this list</dt>
              <dd>
                <kbd>?</kbd>
              </dd>
            </div>
            <div>
              <dt>Close a dialog or menu</dt>
              <dd>
                <kbd>Esc</kbd>
              </dd>
            </div>
            <div>
              <dt>Skip to content</dt>
              <dd>
                <kbd>Tab</kbd>
                <span className="shortcuts-note">first on any page</span>
              </dd>
            </div>
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
