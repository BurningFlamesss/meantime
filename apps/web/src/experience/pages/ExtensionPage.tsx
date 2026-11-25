import { useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { ExtensionPopupCard } from "../components/ExtensionPopupCard";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import type { ChatSettings } from "../chat/useChatFlow";
import { Protected } from "../Protected";
import { useStore } from "../store";

export function ExtensionPage() {
  return (
    <Protected>
      <ExtensionBody />
    </Protected>
  );
}

function ExtensionBody() {
  const { state, saveSettings } = useStore();
  const [site, setSite] = useState("ChatGPT");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [localPausedUntil, setLocalPausedUntil] = useState<number | null>(null);
  if (!state) return null;

  const p = state.profile;
  const s: ChatSettings = {
    ...p.extension,
    pausedUntil: localPausedUntil,
  };
  const campaign = [...state.campaigns].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;

  const update = async (values: Partial<ChatSettings>) => {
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
        eyebrow="PROFILE / EXTENSION POPUP"
        title="Your meantime. One click away."
        description="A working chat preview. Your extension, right beside it."
      />
      <div className="extension-live-layout">
        <ChatWorkspace
          id="extension-chat"
          platform={site}
          campaign={campaign}
          settings={s}
          onSettingsChange={update}
          showPopup={false}
          onActivity={setRunning}
        />
        <ExtensionPopupCard
          settings={s}
          onChange={update}
          disabled={saving || running}
          site={site}
          onSiteChange={setSite}
          balanceMills={p.balance_mills}
          views={p.views}
          seconds={p.seconds}
        />
      </div>
    </div>
  );
}
