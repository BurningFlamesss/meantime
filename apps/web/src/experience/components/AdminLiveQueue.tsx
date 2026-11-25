import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Check, KeyRound, Loader2, RefreshCw, ShieldCheck, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiAsAdmin, clearAdminKey, getAdminKey, setAdminKey } from "../../lib/api";

type Decision = "approve" | "reject" | "suspend";
type Tab = "campaigns" | "tasks" | "payouts" | "insights";
type Kind = "campaigns" | "variants" | "tasks" | "payouts" | "insights";

interface CampaignRow {
  id: string;
  name: string;
  headline: string;
  status: string;
  moderationScore: number | null;
  moderationReasons: string[] | null;
  recommendation: "approve" | "flag";
}

interface VariantRow {
  id: string;
  campaignId: string;
  label: string;
  headline: string;
  moderationReasons: string[] | null;
  recommendation: "approve" | "flag";
}

interface TaskRow {
  id: string;
  email: string | null;
  taskType: string;
  postUrl: string;
  screenshotKey: string;
  rewardMicro: string;
  moderationScore: number | null;
  moderationReasons: string[] | null;
  recommendation: "approve" | "flag";
}

interface PayoutRow {
  id: string;
  userEmail: string | null;
  amountMicro: string;
  status: string;
  method: string | null;
  addressDisplay: string | null;
  trustScoreAtRequest: number | null;
  processorReference: string | null;
  requestedAt: string;
}

interface InsightRow {
  id: string;
  title: string;
  categoryId: string;
  sourceType: string;
  editorialStatus: string;
  moderationScore: number | null;
  moderationReasons: string[] | null;
  destinationUrl: string | null;
}

interface QueueRows {
  campaigns: CampaignRow[];
  variants: VariantRow[];
  tasks: TaskRow[];
}

function money(micro: string | number | null | undefined): string {
  const value = Number(micro);
  return Number.isFinite(value) ? `$${(value / 1_000_000).toFixed(2)}` : "—";
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Operator key rejected.";
    if (error.status === 503) return "Set ADMIN_API_KEY on the API to enable this panel.";
    return `Request failed (${error.status}).`;
  }
  return "Could not reach the API.";
}

function reasonText(reasons: string[] | null): string {
  const first = (reasons ?? []).find(
    (reason) => !reason.startsWith("reviewer:") && !reason.startsWith("recommendation:"),
  );
  return first ? first.replace(/_/g, " ") : "No policy signal";
}

/**
 * Live operator queue. Laya's verdict is shown as advice only; every button
 * here records the human decision and is written to the audit log.
 */
export function AdminLiveQueue() {
  const [operatorKey, setOperatorKey] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [tab, setTab] = useState<Tab>("payouts");
  const [queue, setQueue] = useState<QueueRows | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [insights, setInsights] = useState<InsightRow[]>([]);
  const [notes, setNotes] = useState("");
  const [settleRefs, setSettleRefs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOperatorKey(getAdminKey() ?? "");
  }, []);

  const refresh = useCallback(async () => {
    if (!operatorKey) return;
    setLoading(true);
    setError(null);
    try {
      const [nextQueue, nextPayouts, nextInsights] = await Promise.all([
        apiAsAdmin<QueueRows>("/admin/queue"),
        apiAsAdmin<{ payouts: PayoutRow[] }>("/admin/payouts?status=all&limit=100"),
        apiAsAdmin<InsightRow[]>("/admin/insights"),
      ]);
      setQueue(nextQueue);
      setPayouts(nextPayouts.payouts);
      setInsights(nextInsights);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  }, [operatorKey]);

  useEffect(() => {
    if (operatorKey) void refresh();
  }, [operatorKey, refresh]);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    const next = keyDraft.trim();
    if (!next) return;
    setAdminKey(next);
    setOperatorKey(next);
    setKeyDraft("");
    setError(null);
  };

  const disconnect = () => {
    clearAdminKey();
    setOperatorKey("");
    setQueue(null);
    setPayouts([]);
    setInsights([]);
    setError(null);
  };

  const review = async (kind: Kind, id: string, decision: Decision) => {
    setBusy(`${kind}:${id}:${decision}`);
    try {
      await apiAsAdmin<Record<string, unknown>>(`/admin/${kind}/${id}/review`, {
        method: "POST",
        json: { decision, notes: notes.trim() || undefined },
      });
      toast.success(
        decision === "approve"
          ? "Approved by the operator."
          : decision === "suspend"
            ? "Suspended by the operator."
            : "Rejected by the operator.",
      );
      setNotes("");
      await refresh();
    } catch (err) {
      toast.error(messageFor(err));
    } finally {
      setBusy(null);
    }
  };

  const settle = async (id: string) => {
    const reference = (settleRefs[id] ?? "").trim();
    if (!reference) {
      toast.error("Add the processor reference first.");
      return;
    }
    setBusy(`payouts:${id}:settle`);
    try {
      await apiAsAdmin<Record<string, unknown>>(`/admin/payouts/${id}/settle`, {
        method: "POST",
        json: { processorReference: reference },
      });
      toast.success("Payout marked paid.");
      setSettleRefs((current) => ({ ...current, [id]: "" }));
      await refresh();
    } catch (err) {
      toast.error(messageFor(err));
    } finally {
      setBusy(null);
    }
  };

  const campaigns = queue?.campaigns ?? [];
  const variants = queue?.variants ?? [];
  const tasks = queue?.tasks ?? [];
  const openPayouts = payouts.filter((payout) => ["auditing", "frozen", "approved"].includes(payout.status));
  const openInsights = insights.filter((insight) =>
    ["needs_review", "rejected", "suspended"].includes(insight.editorialStatus),
  );

  if (!operatorKey) {
    return (
      <form className="admin-live admin-live-connect" onSubmit={connect} data-testid="admin-live-connect">
        <div className="admin-live-heading">
          <div>
            <span className="eyebrow">LIVE OPERATOR QUEUE</span>
            <h2>Connect to review real submissions.</h2>
            <p>
              Laya only advises. Approving or rejecting a campaign, task, payout, or insight is
              a human decision and is audit-logged.
            </p>
          </div>
          <KeyRound size={20} />
        </div>
        <label className="admin-field">
          <span>Operator key</span>
          <input
            type="password"
            value={keyDraft}
            onChange={(event) => setKeyDraft(event.target.value)}
            placeholder="ADMIN_API_KEY"
            autoComplete="off"
            data-testid="admin-live-key"
          />
        </label>
        <button className="button primary" type="submit" data-testid="admin-live-connect-button">
          <ShieldCheck size={15} />
          Open live queue
        </button>
        {error ? <div className="admin-error">{error}</div> : null}
      </form>
    );
  }

  return (
    <section className="admin-live" data-testid="admin-live-queue">
      <div className="admin-live-heading">
        <div>
          <span className="eyebrow">LIVE OPERATOR QUEUE</span>
          <h2>Final decisions, recorded.</h2>
          <p>
            Laya&apos;s recommendation is advisory. Every campaign, task and payout below waits
            for your decision; nothing is auto-approved or auto-rejected.
          </p>
        </div>
        <div className="admin-live-actions">
          <button className="button secondary" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : undefined} />
            Refresh
          </button>
          <button className="button text-button" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      </div>

      {error ? (
        <div className="admin-banner" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button className="button text-button" onClick={disconnect}>
            Use a different key
          </button>
        </div>
      ) : null}

      <div className="admin-live-toolbar">
        <div className="segmented-switch">
          {(
            [
              ["payouts", "Payouts", openPayouts.length],
              ["campaigns", "Campaigns", campaigns.length],
              ["tasks", "Tasks", tasks.length],
              ["insights", "Insights", openInsights.length],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              className={tab === value ? "selected" : ""}
              onClick={() => setTab(value)}
              data-testid={`admin-live-tab-${value}`}
            >
              {label}
              <span className="admin-tab-count mono">{count}</span>
            </button>
          ))}
        </div>
        <label className="admin-live-note">
          <span>Reviewer note</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional, audited"
          />
        </label>
      </div>

      {loading && !queue ? (
        <div className="admin-loading">
          <Loader2 size={18} className="spin" />
          Loading the live queue…
        </div>
      ) : null}

      {tab === "payouts" ? (
        <div className="admin-live-list">
          {openPayouts.length === 0 ? (
            <div className="admin-empty">
              <ShieldCheck size={30} />
              <h2>No payouts waiting.</h2>
              <span>New requests appear here as soon as a user asks.</span>
            </div>
          ) : (
            openPayouts.map((payout) => {
              const open = payout.status === "auditing" || payout.status === "frozen";
              return (
                <div className="admin-live-row" key={payout.id} data-testid={`payout-row-${payout.id}`}>
                  <div className="admin-live-row-main">
                    <span className="admin-badge flag">{payout.status}</span>
                    <strong className="mono">{money(payout.amountMicro)}</strong>
                    <span>{payout.userEmail ?? "Unknown user"}</span>
                    <span className="mono">{payout.method ?? "method pending"}</span>
                    <span className="mono">trust {payout.trustScoreAtRequest ?? "—"}</span>
                    <span className="admin-live-destination">{payout.addressDisplay ?? "No destination"}</span>
                  </div>
                  {open ? (
                    <div className="admin-live-row-actions">
                      <button
                        className="button danger"
                        disabled={Boolean(busy)}
                        onClick={() => void review("payouts", payout.id, "reject")}
                        data-testid={`payout-reject-${payout.id}`}
                      >
                        {busy === `payouts:${payout.id}:reject` ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <X size={14} />
                        )}
                        Reject
                      </button>
                      <button
                        className="button primary"
                        disabled={Boolean(busy)}
                        onClick={() => void review("payouts", payout.id, "approve")}
                        data-testid={`payout-approve-${payout.id}`}
                      >
                        {busy === `payouts:${payout.id}:approve` ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Check size={14} />
                        )}
                        Approve payout
                      </button>
                    </div>
                  ) : (
                    <div className="admin-live-settle">
                      <input
                        value={settleRefs[payout.id] ?? ""}
                        onChange={(event) =>
                          setSettleRefs((current) => ({ ...current, [payout.id]: event.target.value }))
                        }
                        placeholder="Processor reference"
                        data-testid={`payout-reference-${payout.id}`}
                      />
                      <button
                        className="button secondary"
                        disabled={Boolean(busy)}
                        onClick={() => void settle(payout.id)}
                        data-testid={`payout-settle-${payout.id}`}
                      >
                        {busy === `payouts:${payout.id}:settle` ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Wallet size={14} />
                        )}
                        Mark paid
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {tab === "campaigns" ? (
        <div className="admin-live-list">
          {campaigns.length === 0 && variants.length === 0 ? (
            <div className="admin-empty">
              <ShieldCheck size={30} />
              <h2>No campaigns waiting.</h2>
              <span>New creative lands here until an operator decides.</span>
            </div>
          ) : (
            <>
              {campaigns.map((campaign) => (
                <div className="admin-live-row" key={campaign.id} data-testid={`campaign-row-${campaign.id}`}>
                  <div className="admin-live-row-main">
                    <span className={`admin-badge ${campaign.recommendation === "approve" ? "ok" : "flag"}`}>
                      {campaign.recommendation === "approve" ? "Laya: approve" : "Laya: flag"}
                    </span>
                    <strong>{campaign.name}</strong>
                    <span>{campaign.headline}</span>
                    <span className="admin-live-destination">
                      {campaign.moderationScore ?? "—"}/100 · {reasonText(campaign.moderationReasons)}
                    </span>
                  </div>
                  <div className="admin-live-row-actions">
                    <button
                      className="button danger"
                      disabled={Boolean(busy)}
                      onClick={() => void review("campaigns", campaign.id, "reject")}
                    >
                      Reject
                    </button>
                    <button
                      className="button primary"
                      disabled={Boolean(busy)}
                      onClick={() => void review("campaigns", campaign.id, "approve")}
                    >
                      Approve
                    </button>
                  </div>
                </div>
              ))}
              {variants.map((variant) => (
                <div className="admin-live-row" key={variant.id}>
                  <div className="admin-live-row-main">
                    <span className="admin-badge flag">variant {variant.label}</span>
                    <strong>{variant.headline}</strong>
                    <span className="admin-live-destination">{reasonText(variant.moderationReasons)}</span>
                  </div>
                  <div className="admin-live-row-actions">
                    <button
                      className="button danger"
                      disabled={Boolean(busy)}
                      onClick={() => void review("variants", variant.id, "reject")}
                    >
                      Reject
                    </button>
                    <button
                      className="button primary"
                      disabled={Boolean(busy)}
                      onClick={() => void review("variants", variant.id, "approve")}
                    >
                      Approve
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      ) : null}

      {tab === "tasks" ? (
        <div className="admin-live-list">
          {tasks.length === 0 ? (
            <div className="admin-empty">
              <ShieldCheck size={30} />
              <h2>No tasks waiting.</h2>
              <span>Task proofs stay here until an operator verifies them.</span>
            </div>
          ) : (
            tasks.map((task) => (
              <div className="admin-live-row" key={task.id}>
                <div className="admin-live-row-main">
                  <span className="admin-badge flag">pending</span>
                  <strong>{task.taskType}</strong>
                  <span>{task.email ?? "Unknown user"}</span>
                  <span className="mono">{money(task.rewardMicro)}</span>
                  <span className="admin-live-destination">
                    {task.postUrl} · proof {task.screenshotKey} · {reasonText(task.moderationReasons)}
                  </span>
                </div>
                <div className="admin-live-row-actions">
                  <button
                    className="button danger"
                    disabled={Boolean(busy)}
                    onClick={() => void review("tasks", task.id, "reject")}
                  >
                    Reject
                  </button>
                  <button
                    className="button primary"
                    disabled={Boolean(busy)}
                    onClick={() => void review("tasks", task.id, "approve")}
                  >
                    Approve & pay
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === "insights" ? (
        <div className="admin-live-list">
          {openInsights.length === 0 ? (
            <div className="admin-empty">
              <ShieldCheck size={30} />
              <h2>No insights waiting.</h2>
              <span>Reader submissions stay here until an operator publishes or rejects them.</span>
            </div>
          ) : (
            openInsights.map((insight) => {
              const recommendation = insight.moderationReasons?.includes("recommendation:approve")
                ? "approve"
                : "flag";
              return (
                <div className="admin-live-row" key={insight.id} data-testid={`insight-row-${insight.id}`}>
                  <div className="admin-live-row-main">
                    <span className={`admin-badge ${recommendation === "approve" ? "ok" : "flag"}`}>
                      {recommendation === "approve" ? "Laya: approve" : "Laya: flag"}
                    </span>
                    <strong>{insight.title}</strong>
                    <span>
                      {insight.categoryId} · {insight.sourceType}
                    </span>
                    <span className="admin-live-destination">
                      {insight.editorialStatus} · {insight.moderationScore ?? "—"}/100 ·{" "}
                      {reasonText(insight.moderationReasons)}
                    </span>
                  </div>
                  <div className="admin-live-row-actions">
                    <button
                      className="button danger"
                      disabled={Boolean(busy)}
                      onClick={() => void review("insights", insight.id, "reject")}
                    >
                      Reject
                    </button>
                    {insight.editorialStatus !== "suspended" ? (
                      <button
                        className="button secondary"
                        disabled={Boolean(busy)}
                        onClick={() => void review("insights", insight.id, "suspend")}
                      >
                        Suspend
                      </button>
                    ) : null}
                    <button
                      className="button primary"
                      disabled={Boolean(busy)}
                      onClick={() => void review("insights", insight.id, "approve")}
                    >
                      Publish
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </section>
  );
}
