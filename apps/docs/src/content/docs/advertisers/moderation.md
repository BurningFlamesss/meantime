---
title: Moderation
description: How ads, insights and tasks are checked, and why a person always decides.
---

Every creative, insight and social task is moderated before it can run.

## 1. Policy checks

Deterministic rules run first, before any network call. They flag clear
abuse, such as known scam phrases, invalid destination URLs, link domains
commonly used for spam, and runs of repeated characters. Copy over the
length limits is refused when it's submitted.

## 2. Classifier recommendation

The copy is then sent to [Laya](https://github.com/NandhaKishorM/laya), an open-source text
classifier served over its `/v1/systemone` endpoint. It answers one neutral
question:

- **Ads:** `legitimate_ad`, `low_quality`, `deceptive`, or `fraud`
- **Tasks:** `normal`, `promo`, `phishing`, or `fraud`

The answer becomes a 0–100 score, where higher means more likely to be
legitimate:

| Score | Recommendation |
| --- | --- |
| 85–100 | Approve, unless a policy check or the classifier's category flagged it |
| Below 85 | Flag for a closer look |

## 3. An admin decides

The classifier **only recommends**. Every submission waits in the admin
queue, and an admin records the final decision. MeanTime never auto-rejects,
and never auto-approves on a classifier result alone.

Moderation **fails closed**: if the classifier is unreachable, slow (over
4 seconds), or returns something malformed, the item is marked
`needs_review` rather than approved.

Laya reads text only. An advertiser's logo and a task's screenshot proof are
always checked by a person: the admin queue shows each ad in the real pill,
logo included.

Editing a campaign, including adding or replacing its logo, sends it back
through moderation and returns it to draft until an admin approves it again.
