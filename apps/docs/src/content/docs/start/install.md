---
title: Install the extension
description: Add MeanTime to Chrome, sign in, and choose what it shows.
---

MeanTime is a Manifest V3 browser extension for Chromium-based browsers
(Chrome, Edge, Brave, Arc).

## 1. Create an account

Sign up on the MeanTime web app with an email and a password, then confirm
your email from the link we send. New accounts get a **$0.50 welcome bonus**,
plus $0.50 more if you joined with a referral link. Both sit in your pending
balance and unlock once you've earned $5.00 from verified ad views (see
[Rewards and referrals](../../earning/rewards/#starter-bonuses)).

### Protect your account

Optional, and recommended once you start earning: open **Security** in the
web app's menu and turn on **two-step sign-in**. Scan the QR code with an
authenticator app (Google Authenticator, Microsoft Authenticator, 1Password,
Aegis and so on), enter the 6-digit code it shows, and save the 10 recovery
codes somewhere safe. From then on, signing in on the web app or in the
extension popup asks for a code after your password. If you lose your phone,
sign in with a recovery code; each works once. We email you whenever
two-step sign-in is turned on or off.

## 2. Add the extension

1. Open the **Extension** page in the web app and follow the install link.
2. Pin MeanTime to your toolbar so the popup is one click away.
3. Open the popup and sign in with the same account.

The extension asks for only three permissions: `storage`, `alarms` and
`idle`. It has no access to your browsing history, tabs, or cookies.

## 3. Choose what it shows

From the popup, or the **Extension** page in the web app:

| Setting | Options |
| --- | --- |
| Content | **Ads** (paid) or **Insights** (short tips, unpaid) |
| Placement | **In the thinking bubble** or **Above prompt box** |
| Display | **Wait time only** (hides when the answer finishes) or **Persist until 5 s** (stays until the view can be verified) |
| Sites | Turn each [supported site](../sites/) on or off |

Settings sync to your account, so they follow you between browsers.

:::tip[Pause any time]
Pause from the ad's menu or from the front of the extension popup, without
opening settings: for 5, 10 or 15 minutes, an hour, until the browser
restarts, or until you turn it back on. While paused, the popup shows how long
is left and a one-click resume. The extension demo on the website has the same
controls.
:::

## If nothing appears

The extension is built to **fail silently**. If it can't reach the API,
can't find a safe place to mount the card, or has no eligible ad, it shows
nothing rather than a broken box. Check that:

- you're signed in from the popup,
- the site is switched on,
- ads aren't paused, and
- you haven't hit the hourly pacing limit (see
  [Verified views](../../earning/verified-views/#pacing)).
