---
title: Campaigns
description: Create a text campaign with an optional logo, set the CPM bid and view length, pay once it is approved, and A/B test copy.
---

Advertisers sign in at the **Advertiser** area of the web app, which has its
own account, separate from member accounts.

## The creative

Ads are short text, always labelled **Ad**, with an optional brand logo. Each
creative has:

| Field | Limit |
| --- | --- |
| Headline | 70 characters |
| Body | 140 characters |
| Call to action | 24 characters |
| Destination | An `https://` URL |
| Logo (optional) | PNG, JPEG or WebP. Cropped to a 128 px square and at most 24 KB after compression. No SVG. |

The logo sits in a small tile at the left of the ad. Without one, the ad
shows the first letter of your link instead. The logo and link belong to the
campaign, so every A/B variant shows the same ones.

The ad fills the width of the space it appears in, the same way on every
assistant. Beyond the logo there are no images, video, audio, or styling that
imitates the host site.

## Funding your account

You don't pay anything to build a campaign or to get it reviewed. Payment
comes **after approval**: an approved campaign shows
**Approved · pay to go live** and starts serving only once your balance
covers its bid.

1. When a campaign is approved you get a notification (the bell in the
   navbar). Open it, or select **Pay to go live** next to the campaign name,
   and the funds form opens already tied to that campaign. **Add funds** at
   the top of the Advertiser area works at any time too.
The funds form walks through four steps: **Amount**, **How to pay**, **Pay**
and **Status**.

2. **Amount to add:** type any amount from $10 to $100,000, or pick one of
   the quick amounts. The form shows roughly how many verified views it buys
   at your bid.
3. **How you will pay.** The options depend on what the operator has set up:
   - **Card**: select **Pay by card** and pay on Stripe's secure checkout
     page. Your balance is credited as soon as Stripe confirms the payment,
     usually within seconds, and approved campaigns go live straight away.
     If the operator passes on the card fee, it is shown as its own line
     before you pay and is not added to your balance.
   - **Nepal QR**: select **Show payment QR**. You get a reference and the
     amount in Nepali rupees, fixed at that moment. Scan the QR with eSewa,
     Khalti or any Fonepay bank app, pay that exact amount, and put the
     reference in the remarks. Then enter the wallet's transaction ID and
     select **I've paid** so the team can find it.
   - **Bank transfer, wire or other**: select **Get payment reference**.
     Nothing is charged at this step.
4. For QR and bank payments you receive a **payment reference** such as
   `MT-7K2Q9XHD`. It is a code *we* give you, not something you need to have.
   Type it into the reference, memo, remarks or description field of your
   payment, so the team can tell that the money is yours.
5. When the money arrives, the MeanTime team matches the reference and
   credits your balance, usually within one business day of the payment
   clearing. You get a notification, the request shows as *credited*, and
   approved campaigns go live at the same moment.

**I've paid** only tells the team where to look; it does not credit anything
by itself. Each request shows a timeline: *Waiting for your payment*, *Being
checked* once you mark it paid, then *Credited* or *Not credited*. If the team
cannot match a payment, the request shows **Not credited** with the reason
they gave, and the same reason is in your notification.

You can have up to five requests awaiting payment and cancel any of them
until it is credited. An unfinished card checkout cancels itself after an
hour. When the balance runs out, delivery pauses until you
top up.

## Pausing a campaign

A live campaign has a **Pause** button next to its name in the studio and on
the **Analytics** page. Pausing takes effect at once: no new views are
served, and a view already on screen is not charged once the campaign is
paused. Your budget, bid, creatives and review status are kept, and **Resume**
puts the campaign back on air without another review. Only an approved
campaign can be paused or resumed.

Changing the bid, the daily cap or the total cap, or removing a variant,
doesn't need another review either; the next ad served uses the new figures. Changing the copy, the
link or the logo sends the campaign back to review.

## Notifications

Status updates arrive in the bell in the navbar instead of by email: campaign
approved or not approved, campaign live, funds credited or not received.
Selecting one takes you to the right place, for example the funds form for a
campaign waiting on payment. MeanTime only sends email to verify your address,
reset your password, and tell you when two-step sign-in is turned on or off.

## Two-step sign-in

Your account holds a prepaid balance, so protect it: select **Security** in
the advertiser studio, scan the QR code with an authenticator app, confirm
with the 6-digit code, and keep the 10 recovery codes offline. Sign-in then
asks for a code after your password. Turning it off needs your password and
a code. If you lose both your phone and your recovery codes, contact support;
an admin confirms it is you before resetting it.

## Bid, budget and view length

- **View length:** how long the ad must be seen to count, from **2 to 15
  seconds** (5 s by default).
- **Bid:** what you pay per **1,000 verified views** (CPM). Typical bids are
  $2.00, $2.50 or $5.00. The minimum is **$0.20 CPM per second of view
  length**, so a **$1.00 CPM** ($0.001 per view) for a 5-second view.
  Every approved, funded campaign is eligible to show; selection is weighted
  by bid, so a $5.00 bid earns about 2.5× the views of a $2.00 bid. The ledger
  still charges each view individually, in whole micro-dollars.
- **Daily cap:** the most the campaign spends in one day. Delivery pauses
  for the rest of the day once it is reached.
- **Total cap (optional):** the most the campaign spends overall. Leave it
  empty to run until you pause it; the 7, 14 and 30-day presets set it to
  that many days of the daily cap. Delivery also stops if your prepaid
  balance runs out first.

There is no minimum spend: you pay only for verified views, so a quiet day
costs less than the cap.

### Reading the forecast

The studio shows a **weekly forecast** as a range of verified views, with the
sum written out: your daily cap divided by the cost of one view at your bid,
times seven days, limited by the total cap if you set one. The high end is
what the caps allow if the daily cap is spent every day; the low end assumes
a quarter of that spend, about what narrow targeting or higher competing bids
can leave you. It is an estimate, not a promise: actual views depend
on how many members are online and on other bids.

You pay only for verified views (see
[Verified views](../../earning/verified-views/)). 55% of each bid goes to the
member who saw it.

## Targeting

Target by **interest category** (for example *Developer tools* or
*Startups*) and by **coarse region**. You can't target individuals, and
MeanTime never stores raw IP addresses.

## A/B testing

A campaign can carry up to **three creatives**: the base (A) and two
variants (B and C). It starts with A only; **Add variant** adds B, then C,
and each variant has a remove button. Removing B moves C into its place.
They share the campaign's bid and budget. Each is moderated separately, and
the analytics page compares them on impressions, verified views, and
click-through rate.

Removing a variant from a live campaign doesn't need another review: it
stops serving at once, and its past views stay in your analytics and
billing history.

## Analytics

The **Analytics** page shows, per campaign: verified views, spend, CTR,
interest-category mix, and a variant comparison with confidence levels.

Above the figures, a quick-edit panel lets you pause or resume the selected
campaign and change its bid, daily cap and total cap without going back to
the studio. Only the fields you change are saved. **Edit creatives** opens
the campaign in the studio, where you change its copy.

The +/− buttons beside each slider move it one step at a time; hold one down
to keep stepping, or hold Shift to move ten steps. To set an exact figure,
type it in the box after the + button and press Enter: the daily cap takes up
to $100,000 and the total cap up to $1,000,000, past the slider's end. The
total cap's +/− buttons move it by one day's cap.

In the studio, a new campaign you have not saved yet is kept in your browser,
so a reload or a trip to another page does not lose it. You get it back the
next time you open the studio, with a **Discard** button if you would rather
start over. Before you switch campaigns, start a new one or sign out with
unsaved edits, the studio asks first. Signing out removes the browser copy.

The Analytics page reopens on the campaign you looked at last.

**Filtered, not charged** lists the views that were filtered out and never
billed, grouped by reason: too short, no activity on the page, no live AI
reply, expired or duplicate reports, views cut off when your budget ran out,
views held by invalid-traffic checks, and views a reviewer reversed and
refunded. The reasons are broad on purpose: the exact fraud rule that fired
is not shown to anyone outside the MeanTime team.
