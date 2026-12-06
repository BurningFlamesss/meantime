import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Bookmark,
  ArrowUp,
  ArrowUpRight,
  Clock3,
  BrainCircuit,
  Server,
  Cpu,
  Sigma,
  Rocket,
  Grid2X2,
  Plus,
  Check,
  BookOpen,
  Send,
  FlaskConical,
  LogIn,
} from "lucide-react";
import { toast } from "sonner";
import type { PublicInsightsResponse } from "@meantime/shared";
import { PageHeader } from "../components/PageHeader";
import { InsightArt } from "../components/InsightArt";
import { GuestNote } from "../components/GuestNote";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "../ui/sheet";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { Protected } from "../Protected";
import { toInsightView, useStore, type InsightView, type SubmissionView } from "../store";
import { api } from "../../lib/api";
import { IS_DEV_MODE } from "../../lib/mode";

const TOPIC_ICONS = [BrainCircuit, Server, Cpu, Sigma, Rocket, Grid2X2] as const;
const COMPOSE_TOPICS = ["AI / ML", "Programming", "Hardware", "Cybersecurity", "Science", "Finance"];
const EMPTY_DRAFT = { title: "", body: "", topic: "AI / ML", source: "" };

type InsightAction = "upvote" | "bookmark" | "read" | "source";
type Draft = typeof EMPTY_DRAFT;

/** What the signed-in reader has done; null for a guest. */
interface Viewer {
  upvotes: string[];
  bookmarks: string[];
  reads: string[];
  submissions: SubmissionView[];
}

interface InsightsViewProps {
  insights: InsightView[];
  viewer: Viewer | null;
  feedStatus: "loading" | "error" | "ready";
  onRetry?: () => void;
  onAct: (id: string, type: InsightAction) => void;
  onPublish: (draft: Draft) => Promise<boolean>;
}

/** Insights is public: guests read the published feed, members also upvote, save and contribute. */
export function InsightsPage() {
  const { loading, signedIn } = useStore();
  if (loading) {
    return (
      <div className="loading-screen" data-testid="loading-screen">
        <span className="loading-mark" />
        <p>Loading insights…</p>
      </div>
    );
  }
  if (signedIn) {
    return (
      <Protected>
        <MemberInsights />
      </Protected>
    );
  }
  return <GuestInsights />;
}

/** Whole units only: a 75-second read is "1m 15s", never "1.25m". */
function readTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

function MemberInsights() {
  const { state, action } = useStore();
  if (!state) return null;
  const p = state.profile;
  return (
    <InsightsView
      insights={state.insights}
      viewer={{ upvotes: p.upvotes, bookmarks: p.bookmarks, reads: p.reads, submissions: state.submissions }}
      feedStatus="ready"
      onAct={(id, type) => void action(`/me/insights/${id}/action`, { action: type }).catch(() => {})}
      onPublish={async (draft) => {
        try {
          await action("/me/insights/submit", draft);
          toast.success("Insight sent to the review deck.");
          return true;
        } catch {
          // The store surfaces the error.
          return false;
        }
      }}
    />
  );
}

function GuestInsights() {
  const navigate = useNavigate();
  const [insights, setInsights] = useState<InsightView[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");

  const load = useCallback(() => {
    setStatus("loading");
    api<PublicInsightsResponse>("/public/insights")
      .then((res) => {
        setInsights(res.insights.map(toInsightView));
        setStatus("ready");
      })
      .catch(() => setStatus("error"));
  }, []);
  useEffect(load, [load]);

  const askToSignIn = (message: string) =>
    toast.info(message, { action: { label: "Sign in", onClick: () => void navigate({ to: "/sign-in" }) } });

  return (
    <InsightsView
      insights={insights}
      viewer={null}
      feedStatus={status}
      onRetry={load}
      onAct={(_id, type) => {
        // Opening a source needs no account; everything that is remembered does.
        if (type === "source") return;
        askToSignIn(type === "upvote" ? "Sign in to upvote insights." : "Sign in to save insights for later.");
      }}
      onPublish={async () => false}
    />
  );
}

function InsightsView({ insights: all, viewer, feedStatus, onRetry, onAct, onPublish }: InsightsViewProps) {
  const [topic, setTopic] = useState("All topics");
  const [time, setTime] = useState("all");
  const [saved, setSaved] = useState(false);
  const [selected, setSelected] = useState<InsightView | null>(null);
  const [mode, setMode] = useState<"explore" | "contribute">("explore");
  const [compose, setCompose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  const filters = useMemo(() => {
    const topics = [...new Set(all.map((i) => i.topic))].slice(0, 5);
    return [
      ["All topics", Grid2X2] as const,
      ...topics.map((t, i) => [t, TOPIC_ICONS[(i + 1) % TOPIC_ICONS.length] ?? Grid2X2] as const),
    ];
  }, [all]);

  const upvoted = (id: string) => viewer?.upvotes.includes(id) ?? false;
  const bookmarked = (id: string) => viewer?.bookmarks.includes(id) ?? false;
  const read = (id: string) => viewer?.reads.includes(id) ?? false;

  const insights = all.filter(
    (i) =>
      (topic === "All topics" || i.topic === topic) &&
      (time === "all" || i.seconds <= Number(time)) &&
      (!saved || bookmarked(i.id)),
  );
  const act = onAct;
  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const sent = await onPublish(draft);
    setBusy(false);
    if (sent) {
      setCompose(false);
      setDraft(EMPTY_DRAFT);
    }
  };

  return (
    <div className="page-container">
      <PageHeader eyebrow="A LITTLE WISER, EVERY DAY" title="Feed your curiosity." description="Big ideas. Small windows.">
        <div className="segmented-switch">
          <button
            data-testid="insights-explore-tab"
            onClick={() => setMode("explore")}
            className={mode === "explore" ? "selected" : ""}
          >
            Explore
          </button>
          <button
            data-testid="insights-contribute-tab"
            onClick={() => setMode("contribute")}
            className={mode === "contribute" ? "selected" : ""}
          >
            Contribute
          </button>
        </div>
      </PageHeader>
      {!viewer && (
        <GuestNote testId="insights-guest-note">
          <strong>Reading as a guest.</strong> Every insight is open to read. Sign in to upvote, save and
          contribute your own.
        </GuestNote>
      )}
      {mode === "explore" ? (
        <>
          <div className="insight-filterbar">
            <div className="topic-filters">
              {filters.map(([t, Icon]) => (
                <button
                  key={t}
                  data-testid={`insights-filter-${t.replaceAll(" ", "-")}`}
                  className={t === topic ? "selected" : ""}
                  onClick={() => setTopic(t)}
                >
                  <Icon size={14} />
                  {t}
                </button>
              ))}
            </div>
            <div className="insight-filter-right">
              <select
                data-testid="insights-time-filter"
                aria-label="Reading time"
                className="select-control"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              >
                <option value="all">Any length</option>
                <option value="30">Up to 30 seconds</option>
                <option value="60">Up to 1 minute</option>
                <option value="180">Up to 3 minutes</option>
              </select>
              {viewer && (
                <button
                  className={`icon-button ${saved ? "selected" : ""}`}
                  data-testid="insights-bookmarked-filter"
                  title="Bookmarked insights"
                  aria-pressed={saved}
                  onClick={() => setSaved(!saved)}
                >
                  <Bookmark size={17} fill={saved ? "currentColor" : "none"} />
                </button>
              )}
            </div>
          </div>
          <div className="insights-grid">
            {insights.map((i) => (
              <article className="insight-card" key={i.id} data-testid={`insight-card-${i.id}`}>
                <button className="insight-open" data-testid={`insight-open-${i.id}`} onClick={() => setSelected(i)}>
                  <InsightArt type={i.visual} />
                  <div className="insight-card-content">
                    <div className="insight-meta">
                      <span>{i.topic}</span>
                      <span>
                        <Clock3 size={10} />
                        {readTime(i.seconds)}
                      </span>
                    </div>
                    <h2>{i.title}</h2>
                    <span className="insight-author">{i.author}</span>
                  </div>
                </button>
                <div className="insight-card-footer">
                  <button
                    title="Upvote insight"
                    data-testid={`insight-upvote-${i.id}`}
                    className={upvoted(i.id) ? "selected" : ""}
                    onClick={() => act(i.id, "upvote")}
                  >
                    <ArrowUp size={13} />
                    <span className="mono">{i.likes + (upvoted(i.id) ? 1 : 0)}</span>
                  </button>
                  {read(i.id) && (
                    <span className="read-check" data-testid={`insight-read-${i.id}`}>
                      <Check size={12} />
                      Read
                    </span>
                  )}
                  <button
                    title="Bookmark insight"
                    data-testid={`insight-bookmark-${i.id}`}
                    className={bookmarked(i.id) ? "selected" : ""}
                    onClick={() => act(i.id, "bookmark")}
                  >
                    <Bookmark size={14} fill={bookmarked(i.id) ? "currentColor" : "none"} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {feedStatus === "loading" && (
            <div className="empty-state" data-testid="insights-loading">
              <span className="mono">—</span>
              <span>Loading insights…</span>
            </div>
          )}
          {feedStatus === "error" && (
            <div className="empty-state" role="alert" data-testid="insights-error">
              <span>We couldn't load insights.</span>
              {onRetry && (
                <button className="button secondary" onClick={onRetry}>
                  Try again
                </button>
              )}
            </div>
          )}
          {feedStatus === "ready" && insights.length === 0 && (
            <div className="empty-state" data-testid="insights-empty">
              <BookOpen size={32} />
              <span>No insights in this view.</span>
              <button
                className="button secondary"
                data-testid="reset-insight-filters"
                onClick={() => {
                  setSaved(false);
                  setTopic("All topics");
                  setTime("all");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </>
      ) : (
        <div className={`contributor-view${IS_DEV_MODE ? "" : " single"}`}>
          {IS_DEV_MODE && (
            <section className="organic-funnel panel">
              <div className="panel-header">
                <h2>Ideas that travel.</h2>
                <span className="sample-label">
                  <FlaskConical size={12} />
                  Sample organic reach · dev only
                </span>
              </div>
              <div className="funnel-chart" data-testid="organic-funnel">
                {(
                  [
                    ["Impressions", 12840, 100],
                    ["Full reads", 6412, 68],
                    ["Source clicks", 1832, 35],
                  ] as const
                ).map(([label, v, w], i) => (
                  <div key={label} className={`funnel-step funnel-${i}`} style={{ width: `${w}%` }}>
                    <span>{label}</span>
                    <b className="mono">{v.toLocaleString()}</b>
                  </div>
                ))}
              </div>
              <div className="organic-footer">
                <span>Organic only</span>
                <span>Separate from ad billing</span>
              </div>
            </section>
          )}
          <section className="brand-insights panel">
            <div className="panel-header">
              <h2>{viewer ? "Your contributions." : "Share what you know."}</h2>
              {viewer && (
                <button className="button primary small" data-testid="new-insight-button" onClick={() => setCompose(true)}>
                  <Plus size={13} />
                  New insight
                </button>
              )}
            </div>
            {!viewer ? (
              <div className="empty-state" data-testid="contribute-signin">
                <LogIn size={28} />
                <span>Sign in to write an insight. Every submission is reviewed before it is published.</span>
              </div>
            ) : viewer.submissions.length === 0 ? (
              <div className="empty-state">
                <BookOpen size={30} />
                <span>Your next insight starts here.</span>
              </div>
            ) : (
              viewer.submissions.map((s) => (
                <div key={s.id} className="submission-row" data-testid={`submission-${s.id}`}>
                  <div>
                    <strong>{s.title}</strong>
                    <span>{s.topic}</span>
                  </div>
                  <span className={s.status === "approved" ? "emerald" : "muted"}>{s.status}</span>
                </div>
              ))
            )}
            <div className="brand-footnote" title="Every submission is moderated before it reaches the feed.">
              <Check size={13} />
              Moderated before publishing
            </div>
          </section>
        </div>
      )}
      <Sheet open={!!selected} onOpenChange={(v) => !v && setSelected(null)}>
        <SheetContent className="insight-sheet" data-testid="insight-reader">
          {selected && (
            <>
              <div className="eyebrow" data-testid="reader-topic">
                {selected.topic} / {readTime(selected.seconds)}
              </div>
              <SheetTitle data-testid="reader-title">{selected.title}</SheetTitle>
              <SheetDescription className="sr-only">Technical insight from {selected.author}</SheetDescription>
              <InsightArt type={selected.visual} />
              <div className="insight-body" data-testid="reader-body">
                {selected.body.split("\n\n").map((paragraph, i) => (
                  <p key={i}>{paragraph}</p>
                ))}
              </div>
              <div className="reader-actions">
                {viewer && (
                  <button
                    data-testid="reader-mark-read"
                    className="button primary"
                    disabled={read(selected.id)}
                    onClick={() => act(selected.id, "read")}
                  >
                    <Check size={14} />
                    {read(selected.id) ? "Read" : "Finish reading"}
                  </button>
                )}
                {selected.source && (
                  <a
                    data-testid="reader-source-link"
                    className="button secondary"
                    href={selected.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => act(selected.id, "source")}
                  >
                    Source docs
                    <ArrowUpRight size={14} />
                  </a>
                )}
                <button
                  className="icon-button"
                  data-testid="reader-bookmark"
                  title="Bookmark"
                  onClick={() => act(selected.id, "bookmark")}
                >
                  <Bookmark size={18} fill={bookmarked(selected.id) ? "currentColor" : "none"} />
                </button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
      <Dialog open={compose} onOpenChange={setCompose}>
        <DialogContent className="compose-modal" data-testid="insight-compose-modal">
          <DialogTitle data-testid="compose-title">One small insight.</DialogTitle>
          <DialogDescription className="sr-only">
            Compose a non-promotional technical insight for editorial review.
          </DialogDescription>
          <form onSubmit={publish}>
            <div className="compose-toolbar">
              <select
                aria-label="Insight topic"
                data-testid="compose-topic"
                className="select-control"
                value={draft.topic}
                onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
              >
                {COMPOSE_TOPICS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <span className="muted mono">{draft.body.length} / 4000</span>
            </div>
            <input
              required
              minLength={5}
              maxLength={100}
              placeholder="Something worth knowing…"
              aria-label="Insight headline"
              className="compose-headline"
              data-testid="compose-headline"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            <textarea
              required
              minLength={40}
              maxLength={4000}
              aria-label="Insight text"
              className="compose-body"
              placeholder="The idea. The nuance. The takeaway."
              data-testid="compose-body"
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
            <div className="compose-source">
              <ArrowUpRight size={14} />
              <input
                type="url"
                required
                placeholder="https://source.docs"
                aria-label="Source URL"
                data-testid="compose-source"
                value={draft.source}
                onChange={(e) => setDraft({ ...draft, source: e.target.value })}
              />
            </div>
            <button type="submit" className="button primary" disabled={busy} data-testid="publish-insight-button">
              {busy ? "Sending…" : "Send for review"}
              <Send size={14} />
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
