import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Privacy policy | MeanTime" }] }),
  component: Privacy,
});

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="doc-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Privacy() {
  return (
    <article className="doc-page">
      <div className="eyebrow">LEGAL</div>
      <h1>Privacy policy</h1>
      <p className="doc-lede">
        MeanTime sits between you and the AI tools you already use. The deal is
        simple: attention earns money, and privacy is not the price.
      </p>

      <Section title="What we never collect">
        <ul>
          <li>Your prompt text is never read, stored, or transmitted.</li>
          <li>No keystroke values are recorded — only trusted event counts.</li>
          <li>No raw IP addresses are stored; only salted hashes for equality checks.</li>
          <li>No browsing history, no third-party analytics, no tracking pixels.</li>
        </ul>
      </Section>

      <Section title="What we collect">
        <p>
          Ad views and their eligibility signals (viewability, focus, cumulative
          time), ad interaction counts, coarse geo cluster, and account data
          needed to pay you, such as a payout destination (for eSewa or Khalti,
          the wallet&apos;s mobile number).
        </p>
        <p>
          Advertisers who pay by card enter their card on Stripe&apos;s own
          checkout page. MeanTime receives the payment result and keeps the
          checkout session ID, never the card details.
        </p>
      </Section>

      <Section title="Ads are always labelled">
        <p>
          Every ad is short text, with at most a small static brand logo, and
          carries an explicit sponsorship label. It is never disguised as
          native content.
        </p>
      </Section>

      <Section title="Your controls">
        <p>
          You can pause ads for 5, 10, 15, or 60 minutes, until the browser
          restarts, or indefinitely — from the extension popup or the in-page
          menu. Dismissed ads are not re-served.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about this policy: <Link to="/">meanime.app</Link>. We answer
          every message.
        </p>
      </Section>
    </article>
  );
}
