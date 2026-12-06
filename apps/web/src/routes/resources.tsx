import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

export const Route = createFileRoute("/resources")({
  head: () => ({ meta: [{ title: "Resources | MeanTime" }] }),
  component: ResourcesPage,
});

const SECTIONS = [
  {
    title: "What the inventory is",
    body: "A short text ad in the wait between a prompt and the AI's answer. There is one ad per tab, no imagery beyond an optional brand logo, no video, and the placement is always labelled. Users can dismiss or pause it at any time.",
  },
  {
    title: "What you pay for",
    body: "A verified view: at least 75% of the ad visible, the page visible, the window focused, and the required view time accumulated (5 seconds by default, configurable from 2 to 15). A click is not required, and a click alone is never a view.",
  },
  {
    title: "Why the auction is interest-aware",
    body: "Campaigns can target interest categories. Interests are declared by the user or inferred only from insight activity inside MeanTime. Advertisers never receive individual profiles, prompt text, or raw location.",
  },
  {
    title: "Creative rules",
    body: "Headline, body, and CTA are plain text and length-limited; an optional logo is a small static PNG, JPEG or WebP (never SVG) that an admin checks by eye. Moderation runs policy checks first, then Laya; a classifier failure fails closed into human review. Rejected copy never serves.",
  },
  {
    title: "Educational contributions",
    body: "Advertisers may submit genuinely useful educational insights. They are labelled as sponsored, are never paid placements, and always require human approval. A contribution earns no impression, no view, and no billing event.",
  },
  {
    title: "Measurement honesty",
    body: "Reach estimates are marked insufficient until there is a real sample. A/B results wait for a minimum sample per side and report confidence rather than declaring an early winner.",
  },
];

function ResourcesPage() {
  return (
    <article className="doc-page">
      <div className="eyebrow">ADVERTISERS</div>
      <h1>Advertiser resources</h1>
      <p className="doc-lede">
        How MeanTime inventory, verification, targeting, and educational
        contributions actually work.
      </p>

      {SECTIONS.map((s) => (
        <section key={s.title} className="doc-section">
          <h2>{s.title}</h2>
          <p>{s.body}</p>
        </section>
      ))}

      <section className="doc-section resource-cta">
        <p>
          Ready to test a campaign? The portal shows moderation, reach
          estimates, and creative guidance before you spend.
        </p>
        <Link to="/advertiser" className="button primary">
          Open advertiser portal
          <ArrowUpRight size={14} />
        </Link>
      </section>
    </article>
  );
}
