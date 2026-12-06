---
title: Supported sites and placements
description: Which AI assistants MeanTime works on, and where the card appears.
---

## Sites

| Assistant | Where |
| --- | --- |
| ChatGPT | chatgpt.com |
| Gemini | gemini.google.com |
| Claude | claude.ai |
| Grok | grok.com and x.com/i/grok |
| DeepSeek | chat.deepseek.com |

Each site has its own adapter that knows how that page signals "generating".
The adapter watches only the response region, never the whole document, and
stops watching after three minutes at most.

## Placements

**In the thinking bubble.** The card sits next to the assistant's own
thinking indicator, where your eyes already are while you wait.

**Above prompt box.** The card sits just above the composer. Use this if you
find the first placement distracting.

Either way, there is **one card per tab**. Cards never stack. During a long
generation a card can be *replaced* (at most three times, and only after the
previous view was settled), never joined by a second one.

## Display modes

- **Wait time only:** the card disappears as soon as the answer finishes.
  Short answers may end before a view is verified, so they won't earn.
- **Persist until 5 s:** the card stays until it has been in view long
  enough to count, then leaves on its own.

Hovering over a card keeps it open, for up to 60 seconds.
