import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Settings2, ArrowUpRight, Zap, Clock3, Check, Power } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { BrandMark } from "../components/Brand";
import { Switch } from "../ui/switch";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import { ExtensionControls } from "../chat/ExtensionControls";
import { Protected } from "../Protected";
import { money, useStore } from "../store";
import { platforms } from "../content";

export function ExtensionPage() {
  return (
    <Protected>
      <ExtensionBody />
    </Protected>
  );
}

function ExtensionBody() {
  const { state, saveSettings } = useStore();
  const [tab, setTab] = useState<"overview" | "settings">("overview");
  const [site, setSite] = useState("ChatGPT");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  if (!state) return null;

  const p = state.profile;
  const s = p.extension;
  const campaign = [...state.campaigns].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;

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
        <section className="extension-popup" data-testid="extension-popup">
          <div className="popup-header">
            <div>
              <BrandMark />
              <strong>meantime</strong>
            </div>
            <button
              title={tab === "overview" ? "Supported sites" : "Overview"}
              data-testid="extension-settings-toggle"
              onClick={() => setTab(tab === "overview" ? "settings" : "overview")}
            >
              <Settings2 size={17} />
            </button>
          </div>
          <div className="popup-power-row">
            <span>
              <Power size={13} />
              {s.enabled ? "Making time count" : "Taking a pause"}
            </span>
            <Switch
              aria-label="Enable MeanTime extension"
              checked={s.enabled}
              disabled={saving || running}
              onCheckedChange={(enabled) => update({ enabled })}
              data-testid="extension-power-switch"
            />
          </div>
          {tab === "overview" ? (
            <>
              <div className="popup-balance">
                <span>YOUR VAULT</span>
                <strong className="mono" data-testid="extension-balance">
                  {money(p.balance_mills, 3)}
                </strong>
                <Link to="/payouts" data-testid="extension-payout-link">
                  Payouts
                  <ArrowUpRight size={12} />
                </Link>
              </div>
              <div className="popup-mini-stats">
                <div>
                  <Zap size={14} />
                  <b className="mono" data-testid="extension-views">{p.views}</b>
                  <span>Verified views</span>
                </div>
                <div>
                  <Clock3 size={14} />
                  <b className="mono">
                    {Math.floor(p.seconds / 3600)}h {Math.floor((p.seconds % 3600) / 60)}m
                  </b>
                  <span>Time reclaimed</span>
                </div>
              </div>
              <div className="popup-expanded-controls">
                <ExtensionControls id="extension" settings={s} onChange={update} disabled={saving || running} />
              </div>
              <div className="popup-site">
                <span>Current site</span>
                <select
                  aria-label="Preview AI site"
                  data-testid="extension-site-select"
                  value={site}
                  disabled={running}
                  onChange={(e) => setSite(e.target.value)}
                >
                  {platforms.map((label) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="popup-settings">
              <div className="eyebrow">SUPPORTED SITES</div>
              {platforms.map((label) => (
                <div className="popup-site-setting" key={label}>
                  <span>{label}</span>
                  <Switch
                    aria-label={`Enable ${label}`}
                    data-testid={`extension-platform-${label}`}
                    checked={s.platforms.includes(label)}
                    disabled={saving || running}
                    onCheckedChange={(on) =>
                      update({
                        platforms: on
                          ? [...s.platforms, label]
                          : s.platforms.filter((v) => v !== label),
                      })
                    }
                  />
                </div>
              ))}
              <div className="popup-privacy">
                <Check size={13} />
                Prompts stay yours.
              </div>
            </div>
          )}
          <div className="popup-footer">
            <span>EXTENSION PREVIEW</span>
            <span className="mono">v1.1</span>
          </div>
        </section>
      </div>
    </div>
  );
}
