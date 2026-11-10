import { useState } from "react";
import { Clock3, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import { ExtensionControls } from "../chat/ExtensionControls";
import { Protected } from "../Protected";
import { useStore } from "../store";
import { platforms } from "../content";

export function SimulatorPage() {
  return (
    <Protected>
      <SimulatorBody />
    </Protected>
  );
}

function SimulatorBody() {
  const { state, saveSettings } = useStore();
  const [campaignId, setCampaignId] = useState("");
  const [platform, setPlatform] = useState("ChatGPT");
  const [seconds, setSeconds] = useState(6);
  const [variant, setVariant] = useState(0);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!state) return null;

  const campaign = state.campaigns.find((c) => c.id === campaignId) ?? null;
  const settings = state.profile.extension;

  const update = async (values: Parameters<typeof saveSettings>[0]) => {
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
    <div className="page-container simulator-lab">
      <PageHeader
        eyebrow="PROFILE / EXPERIENCE LAB"
        title="A normal chat. An extraordinary meantime."
        description="The same workflow as the landing page, with room to experiment."
      />
      <div className="lab-layout">
        <section>
          <div className="lab-toolbar">
            <select
              data-testid="simulator-platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              disabled={running}
              aria-label="AI host"
            >
              {platforms.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <select
              data-testid="simulator-campaign"
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              disabled={running}
              aria-label="Campaign preview"
            >
              <option value="">MeanTime example ad</option>
              {state.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {campaign && (
              <select
                data-testid="simulator-variant"
                disabled={running}
                aria-label="Creative variant"
                value={variant}
                onChange={(e) => setVariant(Number(e.target.value))}
              >
                {["A", "B", "C"].map((v, i) => (
                  <option key={v} value={i}>
                    Variant {v}
                  </option>
                ))}
              </select>
            )}
          </div>
          <ChatWorkspace
            id="simulator"
            platform={platform}
            campaign={campaign}
            variantIndex={variant}
            settings={settings}
            onSettingsChange={update}
            responseSeconds={seconds}
            onActivity={setRunning}
          />
        </section>
        <aside className="lab-controls">
          <div className="lab-controls-title">
            <SlidersHorizontal size={15} />
            <h2>The experience</h2>
          </div>
          <div className="response-speed">
            <span className="control-label">AI RESPONSE</span>
            <div>
              {(
                [
                  [3, "Quick"],
                  [6, "Balanced"],
                  [12, "Deep"],
                ] as const
              ).map(([s, label]) => (
                <button
                  key={s}
                  className={seconds === s ? "selected" : ""}
                  disabled={running}
                  data-testid={`response-speed-${s}`}
                  onClick={() => setSeconds(s)}
                >
                  <Clock3 size={13} />
                  <strong>{s}s</strong>
                  <small>{label}</small>
                </button>
              ))}
            </div>
          </div>
          <ExtensionControls id="lab" settings={settings} onChange={update} disabled={running || saving} />
          <div className="lab-duration">
            <span>Campaign duration</span>
            <b className="mono" data-testid="lab-required-duration">{campaign?.duration_seconds ?? 5}s</b>
          </div>
          <span
            className="lab-note"
            title="Campaigns and variants are selected manually here. No A/B traffic assignment is performed."
          >
            Manual preview · No A/B assignment
          </span>
        </aside>
      </div>
    </div>
  );
}
