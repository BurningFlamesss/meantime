import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: [{ title: "Terms | MeanTime" }] }),
  component: Terms,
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

function Terms() {
  return (
    <article className="doc-page">
      <div className="eyebrow">LEGAL</div>
      <h1>Terms of service</h1>
      <p className="doc-lede">
        Last updated 4 November 2026. These terms cover this self-hosted
        MeanTime deployment. The operator of the instance provides it; the
        authors of the open-source repository do not run it and are not a party
        to your account. This is a working draft for a development deployment,
        not legal advice.
      </p>

      <Section title="Using MeanTime">
        <p>
          By creating an account you agree to these terms and to the
          deployment's privacy policy. You must be at least 18 and provide
          accurate account and payout details. One person may not operate
          multiple accounts to multiply earnings.
        </p>
      </Section>

      <Section title="How you earn">
        <ul>
          <li>
            You receive 55% of what an advertiser pays for a verified view. A
            view counts only after 5,000 ms of cumulative active time while the
            ad is at least 75% visible, the page is visible, and the window is
            focused.
          </li>
          <li>
            Earnings are credited per verified view through a double-entry
            ledger. Pending amounts may be reversed if a view is later found to
            be fraudulent.
          </li>
          <li>
            There is no minimum activity and no guaranteed income. Ad
            availability depends on advertiser demand.
          </li>
        </ul>
      </Section>

      <Section title="Payouts">
        <p>
          Payout requests require at least $5.00 of available balance and are
          reviewed by an operator before approval. Supported destinations are
          bank transfer, a digital wallet such as PayPal, and eSewa or Khalti
          in Nepal. Balances are kept in US dollars; eSewa and Khalti payouts
          are sent in Nepali rupees at the operator&apos;s rate on the day they
          are sent. Approved requests are debited from your balance and sent
          by an operator, not transferred automatically.
        </p>
      </Section>

      <Section title="Advertisers">
        <p>
          Advertisers are responsible for the copy, links, logos, and landing
          pages they submit. Campaigns are labelled text with an optional
          static logo, limited to three creatives sharing one budget and bid. The operator may reject, pause,
          or remove a campaign that violates policy or fails moderation.
          Moderation can fail closed to human review. Spend is charged per
          verified view from a prepaid balance. Card top-ups are processed by
          Stripe; bank and QR top-ups are credited once an operator confirms
          the payment. Any card processing fee is shown before payment and is
          not added to the balance. This build does not provide self-serve
          refunds.
        </p>
      </Section>

      <Section title="Prohibited conduct">
        <ul>
          <li>Automating views, clicks, signups, or task submissions.</li>
          <li>Tampering with the extension, leases, telemetry, or the ledger.</li>
          <li>Submitting malware, phishing, fraud, or deceptive creative.</li>
          <li>Uploading proof images you do not have the right to share.</li>
          <li>Using the service to break the law or another service's terms.</li>
        </ul>
        <p>
          Violations can freeze an account, void pending earnings, and forfeit
          referral bonuses. Welcome and referral bonuses vest only after the
          new user earns $5.00 from verified views.
        </p>
      </Section>

      <Section title="The extension">
        <p>
          The extension is provided as-is. It runs only on the named AI chat
          sites, shows one text ad at a time, and can be paused or disabled at
          any time. It is designed to fail silently: if it cannot reach the API
          or mount an ad, nothing is shown.
        </p>
      </Section>

      <Section title="Availability and warranties">
        <p>
          The service is provided without warranties of any kind, to the extent
          permitted by law. It may be unavailable, lose data, or change
          features. The operator is not liable for indirect or consequential
          losses, or for lost earnings, to the extent permitted by law. Nothing
          here limits rights that cannot be limited by law.
        </p>
      </Section>

      <Section title="Suspension and termination">
        <p>
          You may stop using the service at any time. The operator may suspend
          or terminate an account for fraud, abuse, or a legal requirement.
          Balances tied to confirmed fraud may be voided.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          Material changes will be reflected in the date at the top of this
          page. Continued use after a change means you accept the updated terms.
          Questions go to the operator of this deployment.
        </p>
      </Section>

      <p className="doc-lede" style={{ marginTop: 28 }}>
        See also the{" "}
        <Link to="/privacy" className="auth-link">
          privacy policy
        </Link>
        .
      </p>
    </article>
  );
}
