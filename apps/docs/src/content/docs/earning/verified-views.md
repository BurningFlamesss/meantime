---
title: Verified views
description: What counts as a paid view, how the 55/45 split works, and the pacing limits.
---

## What counts as a view

An ad is paid only when all of these hold for the ad's **required view time**,
counted cumulatively (5 seconds unless the advertiser chose otherwise):

- at least **75% of the card** is inside the viewport,
- the **page is visible** (not a background tab), and
- the **browser window is focused**.

The timer pauses when any condition stops holding and picks up where it left
off when it holds again. It never resets. Switching tabs and coming back does
not cost you progress.

Advertisers can set the required time anywhere from 2 to 15 seconds. The
card shows how long it needs, and the signed lease fixes it, so it can't be
changed after the ad is served.

:::note
Closing an ad before it's verified means no payout for that view. The close
button says so.
:::

## How you're paid

Every view is backed by a **single-use, signed lease** the API issued for that
ad. The extension reports viewing time; the server checks the lease and the
timing before it credits anything. The client can't simply claim a view was
earned.

| | Share |
| --- | --- |
| You | **55%** of the advertiser's bid |
| Platform | 45% |

Advertisers bid per 1,000 verified views (CPM). For example, a $2.50 CPM is
$0.0025 per view, of which you are credited $0.001375. Balances show four
decimals so single views are visible.

All amounts are stored as whole micro-dollars ($1 = 1,000,000), and every
credit has a matching debit in a double-entry ledger. Your balance is the sum
of those entries, not a number that can drift.

## Pacing

To keep the experience calm and the traffic believable to advertisers, ads
are paced in one-hour windows that start with the first ad you see:

| Ads shown this window | Behaviour |
| --- | --- |
| First 12 | An ad can show on any eligible generation |
| 13th to 25th | Roughly one ad every 3 prompts |
| After 25 | No more ads until the window ends |

## Fraud checks

Automated or scripted viewing is filtered out. Signals include unnaturally
regular prompt timing, long streaks of views that end at exactly the minimum
time, and lease reuse. Flagged views aren't paid, and repeated flags lower
the trust score that payouts are reviewed against.

## Why a view didn't count

The impression ledger on your dashboard lists every ad view, with the reason
when it wasn't paid. Filter it to **Not counted** to see only those.

| Status | What it means |
| --- | --- |
| Credited | Verified and added to your balance. |
| Too short | The ad wasn't on screen long enough while visible, in front and focused. |
| No activity | No typing or pasting was detected in the chat before the ad. |
| No reply | The assistant's reply wasn't detected while the ad was showing. |
| Expired | The view was reported too late or from a stale session. Reloading the page fixes this. |
| Duplicate | The view was already counted once. Each ad pays at most once. |
| Campaign ended | The campaign ran out of budget or was paused mid-view. Not your fault. |
| Under review | An automated quality check held the view. |
| Reversed | A reviewer reversed the view after it was credited. |

The reasons are deliberately broad. The exact fraud rule that fired is never
shown, so it can't be used to tune a bot.

