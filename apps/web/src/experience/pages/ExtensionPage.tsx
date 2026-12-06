import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { GuestNote } from "../components/GuestNote";
import { PageHeader } from "../components/PageHeader";
import { ExtensionPopupCard } from "../components/ExtensionPopupCard";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import type { ChatSettings } from "../chat/useChatFlow";
import { platforms } from "../content";
import { useStore } from "../store";

/**
 * Signed-out visitors get the full preview with local-only settings: the same
 * chat, pill and popup, nothing saved and nothing earned. Signing in swaps in
 * the saved profile settings and real balance.
 */
const GUEST_SETTINGS: ChatSettings = {
  enabled: true,
  pausedUntil: null,
  mode: "ads",
  placement: "thinking_indicator",
  display_mode: "persist_until_5s",
  platforms: [...platforms],
};

export function ExtensionPage() {
  const { state, loading, signedIn, saveSettings } = useStore();
  const [site, setSite] = useState("ChatGPT");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [localPausedUntil, setLocalPausedUntil] = useState<number | null>(null);
  const [guest, setGuest] = useState<ChatSettings>(GUEST_SETTINGS);

  if (loading && !state) {
    return (
      <div className="page-container extension-page" aria-busy="true">
        <p className="extension-loading">
          <LoaderCircle size={16} className="spin" aria-hidden="true" /> Loading the preview…
        </p>
      </div>
    );
  }

  const profile = signedIn && state ? state.profile : null;
  const settings: ChatSettings = profile
    ? { ...profile.extension, pausedUntil: localPausedUntil }
    : guest;
  const campaign =
    signedIn && state
      ? ([...state.campaigns].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null)
      : null;

  const update = async (values: Partial<ChatSettings>) => {
    if (!profile) {
      setGuest((current) => ({ ...current, ...values }));
      return;
    }
    if (values.pausedUntil !== undefined) {
      setLocalPausedUntil(values.pausedUntil);
    }
    setSaving(true);
    try {
      await saveSettings(values);
    } catch {
      // Store shows the error.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container extension-page">
      <PageHeader
        eyebrow={profile ? "PROFILE / EXTENSION POPUP" : "EXTENSION / TRY IT"}
        title="Your meantime. One click away."
        description="A working chat preview. Your extension, right beside it."
      />
      {!profile && (
        <GuestNote testId="extension-guest-note">
          <strong>You are previewing as a guest.</strong> Try every setting here; nothing is saved and nothing is
          earned until you sign in.
        </GuestNote>
      )}
      <div className="extension-live-layout">
        <ChatWorkspace
          id="extension-chat"
          platform={site}
          campaign={campaign}
          settings={settings}
          onSettingsChange={update}
          showPopup={false}
          onActivity={setRunning}
        />
        <ExtensionPopupCard
          settings={settings}
          onChange={update}
          disabled={saving || running}
          site={site}
          onSiteChange={setSite}
          balanceMills={profile ? profile.balance_mills : null}
          views={profile ? profile.views : null}
          seconds={profile ? profile.seconds : null}
        />
      </div>
    </div>
  );
}
