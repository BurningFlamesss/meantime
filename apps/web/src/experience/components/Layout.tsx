import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, Outlet, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  Megaphone,
  ShieldCheck,
  MonitorPlay,
  Gift,
  BookOpen,
  Wallet,
  Users,
  Puzzle,
  LogOut,
  FileText,
  Lock,
  UserRound,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "../ui/dropdown-menu";
import { money, useStore } from "../store";
import { Logo } from "./Brand";
import { KeyboardShortcuts } from "./Shortcuts";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";
import { BrandMark } from "./Brand";
import { SITE_URL, adminUrl, docsUrl, siteUrl } from "../../lib/mode";
import { ADVERTISER_SESSION_CHANGED_EVENT, endAdminSession, getAdvertiserToken } from "../../lib/api";
import { useOperatorFlag, useOperatorSession } from "../../lib/operator-session";

const profileLinks = [
  ["Overview", "/dashboard", LayoutDashboard],
  ["Daily insights", "/insights", BookOpen],
  ["Rewards", "/rewards", Gift],
  ["Payouts", "/payouts", Wallet],
  ["Referrals", "/referrals", Users],
  ["Profile", "/profile", UserRound],
  ["Extension popup", "/extension", Puzzle],
  ["AI simulator", "/simulator", MonitorPlay],
  ["Advertiser studio", "/advertiser", Megaphone],
] as const;

type NavPath =
  | "/dashboard"
  | "/insights"
  | "/rewards"
  | "/payouts"
  | "/referrals"
  | "/profile"
  | "/extension"
  | "/simulator"
  | "/advertiser"
  | "/advertiser/analytics";

/** Signed-in personal space. */
const PERSONAL: ReadonlyArray<readonly [string, NavPath]> = [
  ["Overview", "/dashboard"],
  ["Insights", "/insights"],
  ["Rewards", "/rewards"],
  ["Payouts", "/payouts"],
  ["Referrals", "/referrals"],
];

const ADVERTISER: ReadonlyArray<readonly [string, NavPath]> = [
  ["Creative studio", "/advertiser"],
  ["Analytics", "/advertiser/analytics"],
];

/** Pages a visitor can use before creating an account. */
const PUBLIC: ReadonlyArray<readonly [string, NavPath]> = [
  ["Insights", "/insights"],
  ["Reward path", "/rewards"],
  ["Extension", "/extension"],
  ["Simulator", "/simulator"],
];

function testId(path: string): string {
  return path.slice(1).replaceAll("/", "-");
}

/**
 * The console's sections: the live queue's tabs, linked as `/admin?section=`.
 * Keep in step with TABS in AdminLiveQueue.tsx; `review` marks the ones a
 * reviewer key can use (REVIEW_TABS there).
 */
const ADMIN_SECTIONS: ReadonlyArray<{ id: string; label: string; review: boolean }> = [
  { id: "all", label: "Queue", review: true },
  { id: "funds", label: "Funds", review: false },
  { id: "payouts", label: "Payouts", review: false },
  { id: "campaigns", label: "Campaigns", review: true },
  { id: "tasks", label: "Tasks", review: true },
  { id: "insights", label: "Insights", review: true },
  { id: "merch", label: "Merch", review: false },
];

/** "7h 52m", "14m", "<1m": coarse on purpose, the clock ticks every 30 s. */
function timeLeft(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}

/**
 * The workspace switcher on the main site. "Admin console" appears only while
 * an operator session is open on the admin host, which the site learns from a
 * flag that carries the expiry and nothing else (operator-session.ts).
 */
function WorkspaceMenu({
  signedIn,
  operator,
  workspace,
  onPersonal,
  onAdvertiser,
}: {
  signedIn: boolean;
  operator: boolean;
  workspace: string;
  onPersonal: () => void;
  onAdvertiser: () => void;
}) {
  if (!signedIn && !operator) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="workspace-selector"
        data-testid="workspace-menu"
        aria-label={`Workspace: ${signedIn ? workspace : "none"}. Switch workspace`}
        title={
          operator
            ? "Switch between your personal space, the advertiser studio and the admin console"
            : "Switch between your personal space and the advertiser studio"
        }
      >
        <span>{signedIn ? workspace : "Workspace"}</span>
        <ChevronDown size={11} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="profile-dropdown" align="start">
        {signedIn && (
          <>
            <DropdownMenuItem data-testid="workspace-personal" onSelect={onPersonal}>
              <LayoutDashboard aria-hidden="true" />
              Personal space
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="workspace-advertiser" onSelect={onAdvertiser}>
              <Megaphone aria-hidden="true" />
              Advertiser studio
            </DropdownMenuItem>
          </>
        )}
        {operator && (
          <>
            {signedIn && <DropdownMenuSeparator />}
            {/* A full page load: the console is another origin (admin-host-dev.ts). */}
            <DropdownMenuItem asChild data-testid="workspace-admin">
              <a href={adminUrl()}>
                <ShieldCheck aria-hidden="true" />
                Admin console
              </a>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The console's shell on the admin host, a workspace like the other two. Its
 * section nav, countdown and Lock appear only while an operator session is
 * open; before that the page is the sign-in alone.
 */
function AdminShell({ mainRef }: { mainRef: RefObject<HTMLElement | null> }) {
  const session = useOperatorSession();
  const search = useSearch({ strict: false });
  const current = typeof search.section === "string" ? search.section : "all";

  // Links out of the console point at the main site, whose host only the
  // browser knows when VITE_SITE_URL is unset.
  const [site, setSite] = useState(() => ({
    home: SITE_URL ? siteUrl() : "/",
    personal: SITE_URL ? siteUrl("/dashboard") : "/dashboard",
    advertiser: SITE_URL ? siteUrl("/advertiser") : "/advertiser",
  }));
  useEffect(
    () => setSite({ home: siteUrl(), personal: siteUrl("/dashboard"), advertiser: siteUrl("/advertiser") }),
    [],
  );

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!session) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(tick);
  }, [session]);

  const sections = session
    ? ADMIN_SECTIONS.filter((section) => session.role !== "review" || section.review)
    : [];
  const sectionLinks = (prefix: string) =>
    sections.map((section) => (
      <Link
        key={section.id}
        to="/admin"
        search={section.id === "all" ? {} : { section: section.id }}
        className={current === section.id ? "active" : undefined}
        aria-current={current === section.id ? "page" : undefined}
        data-testid={`${prefix}-${section.id}`}
      >
        {section.label}
      </Link>
    ));

  return (
    <div className="site-shell refreshed-shell admin-shell">
      <a href="#main" className="skip-link" data-testid="skip-link">
        Skip to content
      </a>
      <header className="new-navbar" data-auth="admin" data-operator={session ? "open" : "locked"}>
        <div className="new-nav-inner">
          <div className="nav-identity">
            <a className="brand merch-brand" href={site.home} data-testid="brand-home" aria-label="MeanTime home">
              <BrandMark />
              <span className="merch-wordmark">meantime</span>
            </a>
            <DropdownMenu>
              <DropdownMenuTrigger
                className="workspace-selector admin-workspace-selector"
                data-testid="workspace-menu"
                aria-label="Workspace: Admin. Switch workspace"
                title="Switch to your personal space or the advertiser studio on the main site"
              >
                <span className="admin-host-badge mono">Admin</span>
                <ChevronDown size={11} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="profile-dropdown" align="start">
                <DropdownMenuItem asChild data-testid="workspace-personal">
                  <a href={site.personal}>
                    <LayoutDashboard aria-hidden="true" />
                    Personal space
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild data-testid="workspace-advertiser">
                  <a href={site.advertiser}>
                    <Megaphone aria-hidden="true" />
                    Advertiser studio
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-testid="workspace-admin" className="admin-workspace-current" disabled>
                  <ShieldCheck aria-hidden="true" />
                  Admin console
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {session && (
            <nav className="new-desktop-nav admin-section-nav" aria-label="Console sections">
              {sectionLinks("admin-nav")}
            </nav>
          )}
          <div className="new-nav-actions">
            {session && (
              <>
                <span
                  className="admin-session-clock mono"
                  data-testid="admin-session-clock"
                  title={`The session ends at ${new Date(session.expiresAt).toLocaleTimeString()}`}
                >
                  Locks in {timeLeft(session.expiresAt - now)}
                </span>
                <button
                  type="button"
                  className="admin-lock-button"
                  onClick={endAdminSession}
                  data-testid="admin-lock"
                  title="End this console session now"
                  aria-label="Lock the console"
                >
                  <Lock size={12} aria-hidden="true" />
                  <span>Lock</span>
                </button>
              </>
            )}
            <a className="admin-site-link" href={site.home} data-testid="admin-site-link" aria-label="Back to the site">
              <span>Site</span>
              <ArrowUpRight size={11} aria-hidden="true" />
            </a>
            <ThemeToggle />
          </div>
        </div>
        {session && (
          <nav className="mobile-route-nav" aria-label="Console sections">
            {sectionLinks("admin-mobile-nav")}
          </nav>
        )}
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { state, signedIn, loading, signOut } = useStore();
  const advertiser = pathname.startsWith("/advertiser");
  // The advertiser portal has its own session in localStorage, so it is read
  // after mount and re-read when the studio signs in or out.
  const [advertiserSession, setAdvertiserSessionPresent] = useState(false);
  useEffect(() => {
    const check = () => setAdvertiserSessionPresent(!!getAdvertiserToken());
    check();
    window.addEventListener(ADVERTISER_SESSION_CHANGED_EVENT, check);
    return () => window.removeEventListener(ADVERTISER_SESSION_CHANGED_EVENT, check);
  }, [pathname]);

  const mainRef = useRef<HTMLElement | null>(null);
  // The last path focus was moved for. A ref of the path, not a first-run
  // flag, so StrictMode's double effect run does not count as navigation.
  const lastPath = useRef(pathname);
  useEffect(() => {
    window.scrollTo(0, 0);
    // A client-side route change is silent to screen readers and leaves focus
    // on the link that was clicked. Move focus to the new content instead,
    // but not on the first load, where the browser's own focus is correct.
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  // Until the stored session is checked the nav cannot know which variant to
  // show; it keeps its height but stays hidden instead of flashing the wrong one.
  const authPending = loading && !signedIn;
  const links = !signedIn ? PUBLIC : advertiser ? ADVERTISER : PERSONAL;
  const profileName = state?.profile.name ?? "Your MeanTime account";
  const initials = state?.profile.initials ?? "MT";
  const balance = money(state?.profile.balance_mills ?? 0);
  const workspace = advertiser ? "Advertiser" : "Personal";
  const operator = useOperatorFlag() !== null;

  // The console is served on its own subdomain in production, so it gets its
  // own shell: no member nav, wallet or footer that would point back into a
  // site whose session lives on another origin.
  if (pathname.startsWith("/admin")) {
    return <AdminShell mainRef={mainRef} />;
  }
  return (
    <div className="site-shell refreshed-shell">
      <a href="#main" className="skip-link" data-testid="skip-link">
        Skip to content
      </a>
      <header className="new-navbar" data-auth={authPending ? "pending" : signedIn ? "member" : "visitor"}>
        <div className="new-nav-inner">
          <div className="nav-identity">
            <Logo />
            <WorkspaceMenu
              signedIn={signedIn}
              operator={operator}
              workspace={workspace}
              onPersonal={() => navigate({ to: "/dashboard" })}
              onAdvertiser={() => navigate({ to: "/advertiser" })}
            />
          </div>
          <nav className="new-desktop-nav" aria-label="Main navigation">
            {links.map(([label, path]) => (
              <Link
                key={path}
                to={path}
                data-testid={`nav-${testId(path)}`}
                activeProps={{ className: "active" }}
                activeOptions={{ exact: true }}
              >
                {label}
              </Link>
            ))}
            {!signedIn && (
              <a href={docsUrl()} data-testid="nav-docs" className="nav-external">
                Docs
                <ArrowUpRight size={11} aria-hidden="true" />
              </a>
            )}
            {/* The workspace menu is hidden below 850px; this stands in for its admin entry there. */}
            {operator && (
              <a href={adminUrl()} data-testid="nav-admin" className="nav-external nav-admin-entry">
                Admin
                <ArrowUpRight size={11} aria-hidden="true" />
              </a>
            )}
          </nav>
          <div className="new-nav-actions">
            <ThemeToggle />
            {advertiser && advertiserSession ? (
              <NotificationBell key="advertiser" audience="advertiser" />
            ) : !advertiser && signedIn ? (
              <NotificationBell key="member" audience="member" />
            ) : null}
            {signedIn ? (
              <>
                <Link
                  className="nav-wallet mono"
                  data-testid="nav-balance"
                  to="/payouts"
                  aria-label={`Balance ${balance}. Open payouts`}
                  title={`Balance ${balance}. Open payouts`}
                >
                  <Wallet size={13} aria-hidden="true" />
                  {balance}
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="profile-trigger"
                    data-testid="profile-menu-button"
                    aria-label="Open profile menu"
                    title={`${profileName}: profile menu`}
                  >
                    <span className="avatar" aria-hidden="true">
                      {state?.profile.avatar ? <img src={state.profile.avatar} alt="" /> : initials}
                    </span>
                    <ChevronDown size={11} aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="profile-dropdown" data-testid="profile-dropdown">
                    <DropdownMenuLabel data-testid="profile-name">
                      {profileName}
                      <span className="muted block text-xs font-normal mt-1">{state?.profile.email ?? ""}</span>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {profileLinks.map(([label, path, Icon]) => (
                      <DropdownMenuItem
                        key={path}
                        data-testid={`profile-${path.slice(1)}`}
                        onSelect={() => navigate({ to: path })}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem data-testid="profile-docs" onSelect={() => window.location.assign(docsUrl())}>
                      <FileText aria-hidden="true" />
                      Documentation
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      data-testid="profile-signout"
                      onSelect={() => {
                        signOut();
                        navigate({ to: "/" });
                      }}
                    >
                      <LogOut aria-hidden="true" />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <>
                <Link
                  className="nav-advertise"
                  data-testid="nav-advertise"
                  to="/advertiser"
                  title="Run text ads in the AI wait: open the advertiser studio"
                >
                  For brands
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
                <Link className="nav-signin" to="/sign-in" data-testid="nav-signin">
                  Sign in
                </Link>
                <Link className="nav-enter" to="/sign-up" data-testid="nav-launch">
                  Get started
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </>
            )}
          </div>
        </div>
        <nav className="mobile-route-nav" aria-label="Mobile navigation">
          {links.map(([label, path]) => (
            <Link
              key={path}
              to={path}
              data-testid={`mobile-nav-${testId(path)}`}
              activeProps={{ className: "active" }}
              activeOptions={{ exact: true }}
            >
              {label}
            </Link>
          ))}
          {!signedIn && (
            <a href={docsUrl()} data-testid="mobile-nav-docs">
              Docs
            </a>
          )}
          {operator && (
            <a href={adminUrl()} data-testid="mobile-nav-admin" className="mobile-admin-entry">
              Admin
            </a>
          )}
        </nav>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="footer">
        <Logo id="footer-brand-home" />
        <span data-testid="footer-promise">
          <ShieldCheck size={13} aria-hidden="true" />
          Verified attention
          <span className="footer-separator">/</span>
          55% of every verified view to you
        </span>
        <nav className="footer-links" aria-label="Footer">
          <a href={docsUrl()} data-testid="footer-docs">
            Docs
          </a>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </nav>
        <KeyboardShortcuts />
      </footer>
    </div>
  );
}
