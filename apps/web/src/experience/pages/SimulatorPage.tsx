import { useMemo, useRef, useState } from "react";
import {
  Clock3,
  FlaskConical,
  ListChecks,
  LoaderCircle,
  Moon,
  Play,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { CAMPAIGN_DURATION } from "@meantime/shared/constants";
import { GuestNote } from "../components/GuestNote";
import { PageHeader } from "../components/PageHeader";
import { RangeStepper } from "../components/RangeStepper";
import type { Creative, CopyKey } from "../components/AdBox";
import { CreativeFields } from "../components/studio/CreativeFields";
import {
  ChatWorkspace,
  viewToastCopy,
  type ViewSummary,
} from "../chat/ChatWorkspace";
import { ExtensionControls } from "../chat/ExtensionControls";
import { isPausedNow, type ChatSettings, type FlowResult } from "../chat/useChatFlow";
import { STARTER_PROMPTS } from "../chatResponses";
import { Protected } from "../Protected";
import { useStore, type CampaignView } from "../store";
import { platforms } from "../content";
import { useColorMode } from "../../lib/theme";

/** Guests try the lab with local-only settings and the MeanTime example ad. */
const GUEST_SETTINGS: ChatSettings = {
  enabled: true,
  pausedUntil: null,
  mode: "ads",
  placement: "thinking_indicator",
  display_mode: "persist_until_5s",
  platforms: [...platforms],
};

const CUSTOM_DEFAULT: Creative = {
  headline: "Tidewell turns scattered to-dos into one calm plan",
  description: "Tidewell gathers tasks from everywhere into a single, quiet daily plan.",
  cta: "See how it works",
};
const CUSTOM_URL = "https://tidewell.example";

const SPEED_PRESETS = [
  [2, "Quick"],
  [6, "Balanced"],
  [12, "Deep"],
] as const;
const SPEED_MIN = 1;
const SPEED_MAX = 30;
const LOG_MAX = 50;
const GENERIC_PROMPT = "What should I cook tonight?";

type Expected = NonNullable<FlowResult>;

interface Scenario {
  id: string;
  label: string;
  hint: string;
  expect: Expected;
  prompt: string;
  /** Lab state the scenario runs with, derived from the ad's duration. */
  apply: (duration: number, platform: string) => {
    settings: Partial<ChatSettings>;
    seconds: number;
  };
}

const ON: Partial<ChatSettings> = { enabled: true, pausedUntil: null, platforms: [...platforms] };

const SCENARIOS: Scenario[] = [
  {
    id: "full-view",
    label: "Full view",
    hint: "Slow answer, ad stays to its duration",
    expect: "preview",
    prompt: STARTER_PROMPTS[0],
    apply: (d) => ({
      settings: { ...ON, mode: "ads", placement: "thinking_indicator", display_mode: "persist_until_5s" },
      seconds: d + 2,
    }),
  },
  {
    id: "answer-first",
    label: "Answer arrives first",
    hint: "Only while thinking, fast answer",
    expect: "below_threshold",
    prompt: STARTER_PROMPTS[1],
    apply: (d) => ({
      settings: { ...ON, mode: "ads", display_mode: "wait_time_only" },
      seconds: Math.max(SPEED_MIN, Math.min(2, d - 1)),
    }),
  },
  {
    id: "persist",
    label: "Fast answer, ad persists",
    hint: "Until the ad finishes, fast answer",
    expect: "preview",
    prompt: STARTER_PROMPTS[2],
    apply: (d) => ({
      settings: { ...ON, mode: "ads", display_mode: "persist_until_5s" },
      seconds: Math.max(SPEED_MIN, Math.min(2, d - 1)),
    }),
  },
  {
    id: "above-composer",
    label: "Above the composer",
    hint: "Second placement, one-line body",
    expect: "preview",
    prompt: STARTER_PROMPTS[0],
    apply: (d) => ({
      settings: { ...ON, mode: "ads", placement: "above_composer", display_mode: "persist_until_5s" },
      seconds: d + 1,
    }),
  },
  {
    id: "insight",
    label: "Insight mode",
    hint: "No ad, closes on the first token",
    expect: "insight",
    prompt: STARTER_PROMPTS[2],
    apply: () => ({ settings: { ...ON, mode: "insights" }, seconds: 4 }),
  },
  {
    id: "paused",
    label: "Paused",
    hint: "Extension off, answer only",
    expect: "paused",
    prompt: STARTER_PROMPTS[1],
    apply: () => ({ settings: { enabled: false, pausedUntil: null, mode: "ads" }, seconds: 3 }),
  },
  {
    id: "host-off",
    label: "Host turned off",
    hint: "This AI site is unticked",
    expect: "paused",
    prompt: STARTER_PROMPTS[0],
    apply: (_d, platform) => ({
      settings: {
        enabled: true,
        pausedUntil: null,
        mode: "ads",
        platforms: platforms.filter((p) => p !== platform),
      },
      seconds: 3,
    }),
  },
  {
    id: "generic",
    label: "Unpinned prompt",
    hint: "Any other prompt gets the generic reply",
    expect: "preview",
    prompt: GENERIC_PROMPT,
    apply: (d) => ({
      settings: { ...ON, mode: "ads", display_mode: "persist_until_5s" },
      seconds: d + 1,
    }),
  },
];

interface LogEntry {
  id: number;
  at: string;
  scenario: string;
  platform: string;
  source: string;
  summary: ViewSummary;
  expected: Expected | null;
}

export function SimulatorPage() {
  const { state, loading, signedIn } = useStore();
  if (loading && !state) {
    return (
      <div className="page-container simulator-lab" aria-busy="true">
        <p className="extension-loading">
          <LoaderCircle size={16} className="spin" aria-hidden="true" /> Loading
          the lab…
        </p>
      </div>
    );
  }
  if (!signedIn) return <SimulatorView campaigns={[]} saved={GUEST_SETTINGS} guest />;
  return (
    <Protected>
      <MemberSimulator />
    </Protected>
  );
}

function MemberSimulator() {
  const { state, saveSettings } = useStore();
  if (!state) return null;
  return (
    <SimulatorView
      campaigns={state.campaigns}
      saved={state.profile.extension}
      onSave={saveSettings}
      guest={false}
    />
  );
}

const sameSettings = (a: ChatSettings, b: ChatSettings) =>
  a.enabled === b.enabled &&
  (a.pausedUntil ?? null) === (b.pausedUntil ?? null) &&
  a.mode === b.mode &&
  a.placement === b.placement &&
  a.display_mode === b.display_mode &&
  a.platforms.length === b.platforms.length &&
  a.platforms.every((p) => b.platforms.includes(p));

const clock = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

const clampDuration = (value: number) =>
  Math.max(CAMPAIGN_DURATION.MIN_SEC, Math.min(CAMPAIGN_DURATION.MAX_SEC, Math.round(value)));

function SimulatorView({
  campaigns,
  saved,
  onSave,
  guest,
}: {
  campaigns: CampaignView[];
  /** The member's stored extension settings; the lab starts from a copy. */
  saved: ChatSettings;
  onSave?: (values: Partial<ChatSettings>) => Promise<void>;
  guest: boolean;
}) {
  // The lab edits a local copy, so scenarios (pause, host off) never change
  // what the real extension does until the member chooses to save.
  const [settings, setSettings] = useState<ChatSettings>({ ...GUEST_SETTINGS, ...saved });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [platform, setPlatform] = useState("ChatGPT");
  const [source, setSource] = useState("example");
  const [variant, setVariant] = useState(0);
  const [seconds, setSeconds] = useState(6);
  // Follows the site until a theme is picked here.
  const [siteMode] = useColorMode();
  const [adThemeChoice, setAdTheme] = useState<"dark" | "light" | null>(null);
  const adTheme = adThemeChoice ?? siteMode;
  const [running, setRunning] = useState(false);
  const [custom, setCustom] = useState<Creative>(CUSTOM_DEFAULT);
  const [customUrl, setCustomUrl] = useState(CUSTOM_URL);
  const [customLogo, setCustomLogo] = useState<string | null>(null);
  const [customDuration, setCustomDuration] = useState<number>(CAMPAIGN_DURATION.DEFAULT_SEC);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [run, setRun] = useState<{ text: string; nonce: number } | null>(null);
  const [labKey, setLabKey] = useState(0);
  const pending = useRef<Scenario | null>(null);
  const nextId = useRef(1);

  const picked = source.startsWith("c:")
    ? (campaigns.find((c) => `c:${c.id}` === source) ?? null)
    : null;
  const campaign = useMemo(() => {
    if (source === "custom")
      return {
        duration_seconds: customDuration,
        variants: [custom],
        logo: customLogo,
        url: customUrl.trim() || undefined,
      };
    return picked;
  }, [source, custom, customUrl, customLogo, customDuration, picked]);
  const duration = campaign?.duration_seconds ?? CAMPAIGN_DURATION.DEFAULT_SEC;
  const variantCount = picked?.variants.length ?? 0;
  const sourceLabel =
    source === "custom" ? "Custom ad" : picked ? picked.name : "Example ad";

  const update = (values: Partial<ChatSettings>) =>
    setSettings((current) => ({ ...current, ...values }));
  const dirty = !guest && !sameSettings(settings, { ...GUEST_SETTINGS, ...saved });

  const save = async () => {
    if (!onSave) return;
    setSaving(true);
    setSaveError("");
    try {
      await onSave(settings);
    } catch {
      setSaveError("Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const runScenario = (scenario: Scenario) => {
    if (running) return;
    const next = scenario.apply(duration, platform);
    update(next.settings);
    setSeconds(next.seconds);
    pending.current = scenario;
    // The workspace sends the prompt after these props have rendered.
    setRun({ text: scenario.prompt, nonce: Date.now() });
  };

  const record = (_result: FlowResult, summary: ViewSummary) => {
    const scenario = pending.current;
    pending.current = null;
    const entry: LogEntry = {
      id: nextId.current++,
      at: clock(),
      scenario: scenario?.label ?? "Manual prompt",
      platform,
      source: sourceLabel,
      summary,
      expected: scenario?.expect ?? null,
    };
    setLog((current) => [entry, ...current].slice(0, LOG_MAX));
  };

  const resetLab = () => {
    setSettings({ ...GUEST_SETTINGS, ...saved });
    setPlatform("ChatGPT");
    setSource("example");
    setVariant(0);
    setSeconds(6);
    setAdTheme(null);
    setCustom(CUSTOM_DEFAULT);
    setCustomUrl(CUSTOM_URL);
    setCustomLogo(null);
    setCustomDuration(CAMPAIGN_DURATION.DEFAULT_SEC);
    setLog([]);
    setRun(null);
    pending.current = null;
    // Remounting the workspace clears the conversation and any timer.
    setLabKey((k) => k + 1);
    setRunning(false);
  };

  const counts = {
    counted: log.filter((e) => e.summary.result === "preview").length,
    insight: log.filter((e) => e.summary.result === "insight").length,
    missed: log.filter((e) => ["below_threshold", "dismissed", "error"].includes(e.summary.result))
      .length,
    skipped: log.filter((e) => e.summary.result === "paused").length,
  };
  const checked = log.filter((e) => e.expected);
  const matched = checked.filter((e) => e.expected === e.summary.result).length;
  const paused = isPausedNow(settings);

  return (
    <div className="page-container simulator-lab">
      <PageHeader
        eyebrow={guest ? "SIMULATOR / TRY IT" : "PROFILE / EXPERIENCE LAB"}
        title="A normal chat. An extraordinary meantime."
        description={
          guest
            ? "Send a prompt and watch a labelled text ad fill the wait. Nothing is saved or earned."
            : "The same workflow as the landing page, with room to experiment. Nothing here is earned."
        }
      />
      {guest && (
        <GuestNote testId="simulator-guest-note">
          <strong>This is a local preview.</strong> Try the example ad or build
          your own below. Create an account to preview your campaigns and keep
          your extension settings.
        </GuestNote>
      )}
      <div className="lab-layout">
        <section className="lab-main">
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
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setVariant(0);
              }}
              disabled={running}
              aria-label="Ad source"
            >
              <option value="example">MeanTime example ad</option>
              <option value="custom">Custom ad (build your own)</option>
              {campaigns.length > 0 && (
                <optgroup label="Your campaigns">
                  {campaigns.map((c) => (
                    <option key={c.id} value={`c:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {variantCount > 1 && (
              <select
                data-testid="simulator-variant"
                disabled={running}
                aria-label="Creative variant"
                value={variant}
                onChange={(e) => setVariant(Number(e.target.value))}
              >
                {(["A", "B", "C"] as const).slice(0, variantCount).map((v, i) => (
                  <option key={v} value={i}>
                    Variant {v}
                  </option>
                ))}
              </select>
            )}
            <div className="lab-segment" role="group" aria-label="Pill theme">
              {(
                [
                  ["dark", Moon, "Dark host"],
                  ["light", Sun, "Light host"],
                ] as const
              ).map(([value, Icon, label]) => (
                <button
                  key={value}
                  type="button"
                  className={adTheme === value ? "selected" : ""}
                  aria-pressed={adTheme === value}
                  data-testid={`simulator-theme-${value}`}
                  title={`Pill on a ${value} page`}
                  onClick={() => setAdTheme(value)}
                >
                  <Icon size={12} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <ChatWorkspace
            key={labKey}
            id="simulator"
            platform={platform}
            campaign={campaign}
            variantIndex={source === "custom" ? 0 : variant}
            settings={settings}
            onSettingsChange={update}
            responseSeconds={seconds}
            onActivity={setRunning}
            onResult={record}
            adTheme={adTheme}
            runRequest={run}
          />

          {source === "custom" && (
            <section className="panel lab-panel" data-testid="simulator-custom">
              <div className="panel-header">
                <h2>Custom ad</h2>
                <span className="mono">PREVIEW ONLY · NOT SAVED</span>
              </div>
              <CreativeFields
                creative={custom}
                onChange={(key: CopyKey, value) => setCustom((c) => ({ ...c, [key]: value }))}
                link={customUrl}
                onLinkChange={setCustomUrl}
                logo={customLogo}
                onLogoChange={setCustomLogo}
              />
              <label className="lab-range">
                <span>
                  View duration
                  <b className="mono" data-testid="simulator-custom-duration-value">
                    {customDuration}s
                  </b>
                </span>
                <RangeStepper
                  className=""
                  min={CAMPAIGN_DURATION.MIN_SEC}
                  max={CAMPAIGN_DURATION.MAX_SEC}
                  step={1}
                  unit="second"
                  value={customDuration}
                  disabled={running}
                  aria-label="View duration"
                  data-testid="simulator-custom-duration"
                  onChange={(v) => setCustomDuration(clampDuration(v))}
                />
                <small>
                  Campaigns choose {CAMPAIGN_DURATION.MIN_SEC}–{CAMPAIGN_DURATION.MAX_SEC}s of
                  in-view time per counted view.
                </small>
              </label>
            </section>
          )}

          <section className="panel lab-panel" data-testid="simulator-scenarios">
            <div className="panel-header">
              <h2>
                <FlaskConical size={14} aria-hidden="true" /> Scenarios
              </h2>
              <span className="mono">SETS THE LAB, THEN SENDS A PROMPT</span>
            </div>
            <div className="lab-scenarios">
              {SCENARIOS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={running}
                  data-testid={`scenario-${s.id}`}
                  onClick={() => runScenario(s)}
                >
                  <span className="lab-scenario-title">
                    <Play size={11} aria-hidden="true" /> {s.label}
                  </span>
                  <small>{s.hint}</small>
                  <span className="lab-scenario-expect mono">
                    EXPECT · {viewToastCopy({ result: s.expect, viewed: 0, required: duration, kind: s.expect === "insight" ? "insight" : "ad" }).title}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel lab-panel" data-testid="simulator-log">
            <div className="panel-header">
              <h2>
                <ListChecks size={14} aria-hidden="true" /> Event log
              </h2>
              <button
                type="button"
                className="lab-text-button"
                data-testid="simulator-log-clear"
                disabled={log.length === 0}
                onClick={() => setLog([])}
              >
                <Trash2 size={12} aria-hidden="true" /> Clear
              </button>
            </div>
            <div className="lab-counters">
              {(
                [
                  ["Counted views", counts.counted, "counted"],
                  ["Insights", counts.insight, "insight"],
                  ["Not counted", counts.missed, "missed"],
                  ["No ad shown", counts.skipped, "skipped"],
                ] as const
              ).map(([label, value, key]) => (
                <div key={key} data-testid={`simulator-count-${key}`}>
                  <b className="mono">{value}</b>
                  <small>{label}</small>
                </div>
              ))}
              <div data-testid="simulator-count-expected">
                <b className="mono">{checked.length ? `${matched}/${checked.length}` : "—"}</b>
                <small>As expected</small>
              </div>
            </div>
            {log.length === 0 ? (
              <p className="lab-empty">
                Send a prompt or run a scenario. Each finished prompt lands here.
              </p>
            ) : (
              <ol className="lab-log">
                {log.map((e) => {
                  const copy = viewToastCopy(e.summary);
                  const ok = e.expected ? e.expected === e.summary.result : null;
                  return (
                    <li key={e.id} className={`tone-${copy.tone}`} data-testid="simulator-log-entry">
                      <span className="mono lab-log-time">{e.at}</span>
                      <span className="lab-log-main">
                        <strong>{copy.title}</strong>
                        <small>
                          {e.scenario} · {e.platform} · {e.source}
                        </small>
                      </span>
                      <span className="mono lab-log-view">
                        {e.summary.kind === "ad"
                          ? `${e.summary.viewed.toFixed(1)}/${e.summary.required}s`
                          : "insight"}
                      </span>
                      {ok !== null && (
                        <span className={`lab-log-check mono ${ok ? "ok" : "bad"}`}>
                          {ok ? "PASS" : "DIFF"}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </section>

        <aside className="lab-controls">
          <div className="lab-controls-title">
            <SlidersHorizontal size={15} />
            <h2>The experience</h2>
            <button
              type="button"
              className="lab-text-button"
              data-testid="simulator-reset"
              disabled={running}
              onClick={resetLab}
              title="Restore every lab control and clear the log"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset
            </button>
          </div>
          <div className="response-speed">
            <span className="control-label">AI RESPONSE</span>
            <div>
              {SPEED_PRESETS.map(([s, label]) => (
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
            <label className="lab-range compact">
              <span>
                Answer after
                <b className="mono" data-testid="response-speed-value">
                  {seconds}s
                </b>
              </span>
              <RangeStepper
                className=""
                min={SPEED_MIN}
                max={SPEED_MAX}
                step={1}
                unit="second"
                value={seconds}
                disabled={running}
                aria-label="Seconds until the answer arrives"
                data-testid="response-speed-slider"
                onChange={setSeconds}
              />
            </label>
          </div>
          <ExtensionControls
            id="lab"
            settings={settings}
            onChange={update}
            disabled={running}
          />
          <div className="control-group lab-hosts">
            <span className="control-label">ACTIVE ON</span>
            <div>
              {platforms.map((p) => {
                const on = settings.platforms.includes(p);
                return (
                  <label key={p} className={on ? "selected" : ""}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={running}
                      data-testid={`lab-host-${p.toLowerCase()}`}
                      onChange={() =>
                        update({
                          platforms: on
                            ? settings.platforms.filter((x) => x !== p)
                            : [...settings.platforms, p],
                        })
                      }
                    />
                    {p}
                  </label>
                );
              })}
            </div>
            <label className={`lab-switch ${paused ? "" : "selected"}`}>
              <input
                type="checkbox"
                checked={!paused}
                disabled={running}
                data-testid="lab-enabled"
                onChange={() => update({ enabled: paused, pausedUntil: null })}
              />
              {paused ? "MeanTime is paused" : "MeanTime is on"}
            </label>
          </div>
          <div className="lab-duration">
            <span>Campaign duration</span>
            <b className="mono" data-testid="lab-required-duration">
              {duration}s
            </b>
          </div>
          {!guest && (
            <div className="lab-save">
              <button
                type="button"
                className="button small"
                disabled={!dirty || saving || running}
                data-testid="simulator-save-settings"
                onClick={() => void save()}
              >
                <Save size={12} aria-hidden="true" />
                {saving ? "Saving…" : dirty ? "Save to my extension" : "Matches my extension"}
              </button>
              {saveError && (
                <small className="lab-error" role="alert">
                  {saveError}
                </small>
              )}
            </div>
          )}
          <span
            className="lab-note"
            title="Campaigns and variants are selected manually here. No A/B traffic assignment is performed."
          >
            {guest ? "Local preview · Nothing saved or earned" : "Lab changes stay here until saved · No A/B assignment"}
          </span>
        </aside>
      </div>
    </div>
  );
}
