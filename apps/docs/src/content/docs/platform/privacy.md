---
title: Privacy
description: What MeanTime collects, what it never collects, and why.
---

MeanTime only needs to know that an ad was on screen long enough to count.
It doesn't need to know what you asked the assistant, and it never looks.

## Never collected

- **Your prompts and the assistant's answers.** The extension notices *that*
  you sent a prompt so it can time an ad. It never reads, stores, or sends
  the text.
- **Your IP address.** The API turns it into a coarse region in memory and
  keeps only a salted hash, used to spot duplicate accounts. The raw address
  is never stored, logged, or returned, and never sent to anyone else: see
  [Where your region comes from](#where-your-region-comes-from).
- **Your browsing history.** The extension runs only on the
  [supported assistant sites](../../start/sites/). It has no access to other tabs.

## What we keep

| Data | Why |
|---|---|
| Email and a password hash | Your account. We never store the password itself. |
| Two-step sign-in, if you turn it on | The authenticator secret, encrypted, and hashes of your recovery codes. |
| Interests | Ones you choose, plus suggestions you can accept or remove. Suggestions come only from how you use insights inside MeanTime. |
| Viewing time, clicks, and leases per ad | To verify views and pay you. |
| Coarse region, such as `NA-WEST` | To match ads to campaigns that target your region. |
| Your network's AS number | The public number of your internet provider's network, recorded at sign-up and sign-in to spot accounts farmed from one data centre. It names the provider, not you. |
| An extension device ID | A random identifier, used to stop one device from earning twice. |
| Payout destination | To send your money. For eSewa and Khalti this is the wallet's mobile number. |
| Advertiser payments | The amount, the `MT-` reference, and the wallet or bank transaction ID you enter. Card details go only to Stripe on its own checkout page; MeanTime keeps the checkout session ID, never the card. |
| Task screenshots | For an admin to review a social task. |

## Where your region comes from

MeanTime looks up your address in a database file kept on its own server
(DB-IP's free country and network lists, refreshed monthly). The lookup
happens in memory, so no geolocation service learns who visits. The country
is folded into a wide region such as `NA-WEST` and then dropped; only the
region, the network number above and a salted hash are kept. Nothing asks
your browser for your location.

[IP Geolocation by DB-IP](https://db-ip.com), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## The extension's permissions

The extension asks for `storage`, `alarms`, and `idle`, plus access to the
supported assistant sites and the MeanTime API. It renders ads with plain
text inside a closed Shadow DOM, so the host page can't read the ad and the
ad can't read the page.

## No third-party tracking

There are no analytics SDKs, pixels, or ad-network scripts in the web app or
the extension. When you click an ad, the extension tells the MeanTime API
about the click, and the link opens the advertiser's site.

## Your controls

- Pause ads, snooze them, or turn them off per site from the extension
  popup.
- Switch to [Insights](../../earning/insights/) for no ads at all.
- Remove any suggested interest from your profile.
- Turn on two-step sign-in under **Security** in the web app (see
  [Install](../../start/install/#protect-your-account)).
