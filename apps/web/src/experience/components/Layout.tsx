import { useEffect, type ReactNode } from "react";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronDown,
  FlaskConical,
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
  LogIn,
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

const profileLinks = [
  ["Overview", "/dashboard", LayoutDashboard],
  ["Daily insights", "/insights", BookOpen],
  ["Rewards", "/rewards", Gift],
  ["Payouts", "/payouts", Wallet],
  ["Referrals", "/referrals", Users],
  ["Extension popup", "/extension", Puzzle],
  ["AI simulator", "/simulator", MonitorPlay],
  ["Advertiser studio", "/advertiser", Megaphone],
  ["Admin console", "/admin", ShieldCheck],
] as const;

const PERSONAL = [
  ["Overview", "/dashboard"],
  ["Insights", "/insights"],
  ["Rewards", "/rewards"],
  ["Payouts", "/payouts"],
  ["Referrals", "/referrals"],
] as const;

const ADVERTISER = [
  ["Creative studio", "/advertiser"],
  ["Analytics", "/advertiser/analytics"],
] as const;

const HOME = [
  ["The experience", "/#the-charge"],
  ["Daily insights", "/insights"],
  ["The rewards", "/rewards"],
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { state, signedIn, signOut } = useStore();
  const home = pathname === "/";
  const advertiser = pathname.startsWith("/advertiser");

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const links = home ? HOME : advertiser ? ADVERTISER : PERSONAL;
  const profileName = state?.profile.name ?? "Your MeanTime account";
  const initials = state?.profile.initials ?? "MT";

  return (
    <div className="site-shell refreshed-shell">
      <header className="new-navbar">
        <div className="new-nav-inner">
          <div className="nav-identity">
            <Logo />
            {!home && (
              <DropdownMenu>
                <DropdownMenuTrigger className="workspace-selector" data-testid="workspace-menu">
                  <span>{advertiser ? "Advertiser" : "Personal"}</span>
                  <ChevronDown size={11} />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="profile-dropdown" align="start">
                  <DropdownMenuItem data-testid="workspace-personal" onSelect={() => navigate({ to: "/dashboard" })}>
                    <LayoutDashboard />
                    Personal space
                  </DropdownMenuItem>
                  <DropdownMenuItem data-testid="workspace-advertiser" onSelect={() => navigate({ to: "/advertiser" })}>
                    <Megaphone />
                    Advertiser studio
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <nav className="new-desktop-nav" aria-label="Main navigation">
            {links.map(([label, path]) =>
              path.startsWith("#") ? (
                <a key={path} href={path} data-testid="nav-how-it-works">
                  {label}
                </a>
              ) : (
                <Link
                  key={path}
                  to={path as any}
                  data-testid={`nav-${path.slice(1).replaceAll("/", "-")}`}
                  activeProps={{ className: "active" }}
                  activeOptions={{ exact: true }}
                >
                  {label}
                </Link>
              ),
            )}
          </nav>
          <div className="new-nav-actions">
            {home ? (
              <>
                <Link className="nav-advertise" data-testid="nav-advertise" to="/advertiser">
                  For brands
                  <ArrowUpRight size={12} />
                </Link>
                <Link className="nav-enter" to={signedIn ? "/dashboard" : "/sign-in"} data-testid="nav-launch">
                  {signedIn ? "Enter MeanTime" : "Sign in"}
                  <ArrowUpRight size={14} />
                </Link>
              </>
            ) : (
              <Link className="nav-wallet mono" data-testid="nav-balance" to="/payouts">
                <Wallet size={13} />
                {money(state?.profile.balance_mills ?? 0)}
              </Link>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                className="profile-trigger"
                data-testid="profile-menu-button"
                aria-label="Open profile menu"
              >
                <span className="avatar">{initials}</span>
                <ChevronDown size={11} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="profile-dropdown" data-testid="profile-dropdown">
                <DropdownMenuLabel data-testid="profile-name">
                  {profileName}
                  <span className="muted block text-xs font-normal mt-1">
                    {state?.profile.email ?? "Not signed in"}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {profileLinks.map(([label, path, Icon]) => (
                  <DropdownMenuItem
                    key={path}
                    data-testid={`profile-${path.slice(1)}`}
                    onSelect={() => navigate({ to: path })}
                  >
                    <Icon />
                    {label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                {signedIn ? (
                  <DropdownMenuItem
                    data-testid="profile-signout"
                    onSelect={() => {
                      signOut();
                      navigate({ to: "/" });
                    }}
                  >
                    <LogOut />
                    Sign out
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem data-testid="profile-signin" onSelect={() => navigate({ to: "/sign-in" })}>
                    <LogIn />
                    Sign in
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {!home && (
          <nav className="mobile-route-nav" aria-label="Mobile navigation">
            {links.map(([label, path]) => (
              <Link
                key={path}
                to={path as any}
                data-testid={`mobile-nav-${path.slice(1).replaceAll("/", "-")}`}
                activeProps={{ className: "active" }}
                activeOptions={{ exact: true }}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="footer">
        <Logo id="footer-brand-home" />
        <span data-testid="simulation-notice">
          <FlaskConical size={13} />
          Verified attention
          <span className="footer-separator">/</span>
          55% of every verified view to you
        </span>
        <span className="footer-note">Nothing wasted. Everything gained.</span>
      </footer>
    </div>
  );
}
