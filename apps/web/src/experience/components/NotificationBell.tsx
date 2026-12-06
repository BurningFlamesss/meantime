import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bell, CheckCheck } from "lucide-react";
import type { NotificationKind } from "@meantime/shared";
import { api, apiAsAdvertiser } from "../../lib/api";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

interface InboxItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

interface Inbox {
  notifications: InboxItem[];
  unread: number;
}

// Status changes are rare (a review, a payout), so a minute is plenty and
// keeps an idle tab from hammering the API. Hidden tabs skip the poll.
const POLL_MS = 60_000;

const BAD: ReadonlySet<NotificationKind> = new Set([
  "funds_not_received",
  "campaign_rejected",
  "payout_rejected",
  "task_rejected",
  "reward_declined",
]);

function ago(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * In-app inbox for status updates (money credited, campaign approved,
 * payout paid…), in place of transactional email. Members read
 * `/me/notifications`; the advertiser studio reads the advertiser's own.
 * Any failure hides the badge rather than showing an error in the navbar.
 */
export function NotificationBell({ audience }: { audience: "member" | "advertiser" }) {
  const navigate = useNavigate();
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [open, setOpen] = useState(false);
  const base = audience === "advertiser" ? "/advertiser/notifications" : "/me/notifications";

  const call = useCallback(
    <T,>(path: string, init?: RequestInit & { json?: unknown }) =>
      audience === "advertiser" ? apiAsAdvertiser<T>(path, init) : api<T>(path, init),
    [audience],
  );

  const load = useCallback(async () => {
    try {
      setInbox(await call<Inbox>(base));
    } catch {
      setInbox(null);
    }
  }, [base, call]);

  useEffect(() => {
    setInbox(null);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const markRead = async (body: { ids: string[] } | { all: true }) => {
    const now = new Date().toISOString();
    setInbox((prev) =>
      prev
        ? {
            unread: "all" in body ? 0 : Math.max(0, prev.unread - body.ids.length),
            notifications: prev.notifications.map((n) =>
              n.readAt || ("ids" in body && !body.ids.includes(n.id)) ? n : { ...n, readAt: now },
            ),
          }
        : prev,
    );
    try {
      const result = await call<{ unread: number }>(`${base}/read`, { method: "POST", json: body });
      setInbox((prev) => (prev ? { ...prev, unread: result.unread } : prev));
    } catch {
      void load();
    }
  };

  const openItem = (item: InboxItem) => {
    if (!item.readAt) void markRead({ ids: [item.id] });
    if (!item.link) return;
    setOpen(false);
    void navigate({ href: item.link });
  };

  const unread = inbox?.unread ?? 0;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      <PopoverTrigger
        className="nav-bell"
        data-testid="notifications-button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        title="Notifications"
      >
        <Bell size={15} aria-hidden="true" />
        {unread > 0 ? (
          <span className="nav-bell-count mono" data-testid="notifications-unread">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="inbox-panel" data-testid="notifications-panel">
        <div className="inbox-head">
          <span className="eyebrow">NOTIFICATIONS</span>
          {unread > 0 ? (
            <button type="button" onClick={() => void markRead({ all: true })} data-testid="notifications-read-all">
              <CheckCheck size={12} aria-hidden="true" />
              Mark all read
            </button>
          ) : null}
        </div>
        {inbox === null ? (
          <p className="inbox-empty">—</p>
        ) : inbox.notifications.length === 0 ? (
          <p className="inbox-empty">
            Nothing yet. Reviews, credits and payouts show up here instead of in your email.
          </p>
        ) : (
          <ul className="inbox-list">
            {inbox.notifications.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`inbox-item ${item.readAt ? "" : "unread"} ${BAD.has(item.kind) ? "bad" : ""}`}
                  onClick={() => openItem(item)}
                  data-testid={`notification-${item.kind}`}
                >
                  <span className="inbox-dot" aria-hidden="true" />
                  <span className="inbox-text">
                    <strong>{item.title}</strong>
                    <span>{item.body}</span>
                    <time className="mono" dateTime={item.createdAt}>
                      {ago(item.createdAt)}
                    </time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
