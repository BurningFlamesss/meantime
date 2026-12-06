import type { PlatformSelectorConfig } from "@meantime/shared";

export type MountPosition = "after" | "before" | "append";

export interface MountTarget {
  element: HTMLElement;
  position: MountPosition;
}

/**
 * Implement this interface to add a new AI platform. A minimal adapter is a
 * selector config plus anchor-locator functions.
 */
export interface PlatformAdapter {
  readonly platformId: string;
  readonly hostPatterns: string[];
  readonly config: PlatformSelectorConfig;

  matches(hostname: string, pathname: string): boolean;

  /** Anchor under the user's just-submitted prompt bubble. */
  getUserMessageActionSlot(latestMessageNode: HTMLElement): MountTarget | HTMLElement | null;
  /** Anchor at the footer of the AI response block (adapter detail, not a user-facing slot). */
  getAiMessageFooterSlot(latestAiNode: HTMLElement): MountTarget | HTMLElement | null;
  /**
   * Anchor in the conversation flow where the assistant's thinking bubble
   * appears: immediately after the latest user turn. This is the user-facing
   * "In the thinking bubble" slot.
   */
  getThinkingSlot(): MountTarget | HTMLElement | null;
  /** Anchor strictly above the prompt / composer box without layout shift. */
  getAboveComposerSlot(): MountTarget | HTMLElement | null;

  /** Latest user message node, used as the primary injection anchor. */
  findLatestUserMessage(): HTMLElement | null;
  /** Get unique message key/id to survive DOM node reuse across virtualized lists. */
  getMessageKey(node: HTMLElement | null): string | HTMLElement | null;
  /** Latest AI message node (may still be streaming). */
  findLatestAiMessage(): HTMLElement | null;
}

export abstract class BaseAdapter implements PlatformAdapter {
  abstract readonly platformId: string;
  abstract readonly config: PlatformSelectorConfig;

  get hostPatterns(): string[] {
    return this.config.hostPatterns;
  }

  matches(hostname: string, _pathname: string): boolean {
    const host = hostname.toLowerCase();
    return this.hostPatterns.some((p) => host === p || host.endsWith(`.${p}`));
  }

  protected qs<T extends Element = HTMLElement>(selector: string): T | null {
    return document.querySelector<T>(selector);
  }

  protected qsAll<T extends Element = HTMLElement>(selector: string): T[] {
    return Array.from(document.querySelectorAll<T>(selector));
  }

  /** Last match in document order. */
  protected last<T extends Element = HTMLElement>(selector: string): T | null {
    const all = this.qsAll<T>(selector);
    return all.length > 0 ? (all[all.length - 1] as T) : null;
  }

  findLatestUserMessage(): HTMLElement | null {
    return this.last(this.config.userMessageSelector);
  }

  getMessageKey(node: HTMLElement | null): string | HTMLElement | null {
    if (!node) return null;
    return node.getAttribute("id") ?? node.getAttribute("data-message-id") ?? node;
  }

  findLatestAiMessage(): HTMLElement | null {
    return this.last(this.config.aiMessageSelector);
  }

  getUserMessageActionSlot(latestMessageNode: HTMLElement): MountTarget | HTMLElement | null {
    const action = latestMessageNode.querySelector<HTMLElement>("[class*='action'], footer");
    const target = action ?? latestMessageNode;
    target.style.position = "relative";
    return { element: target, position: "append" };
  }

  getAiMessageFooterSlot(latestAiNode: HTMLElement): MountTarget | HTMLElement | null {
    const action = latestAiNode.querySelector<HTMLElement>("[class*='action'], footer");
    const target = action ?? latestAiNode;
    target.style.position = "relative";
    return { element: target, position: "append" };
  }

  /**
   * Containers that wrap one whole user turn, most specific to the platform
   * first. The first ancestor of the user message matching one of these, in
   * this order (not document nearest-first), is the turn the ad follows.
   */
  protected readonly userTurnSelectors: readonly string[] = [
    "article",
    "[data-testid*='conversation-turn']",
    "[data-turn-key]",
    "li[id]",
    "[data-content-search-unit-key]",
  ];

  protected findUserTurn(user: HTMLElement): HTMLElement {
    for (const selector of this.userTurnSelectors) {
      const turn = user.closest<HTMLElement>(selector);
      if (turn && turn !== document.body) return turn;
    }
    return user;
  }

  getThinkingSlot(): MountTarget | HTMLElement | null {
    // A sibling after the user's whole turn, never inside it: that is where
    // every supported platform renders its thinking indicator, it exists
    // before the indicator mounts, and the ad never inherits the user
    // bubble's right alignment or the action row's hover-only visibility.
    // Nothing on the host page is restyled; the widget aligns its own host
    // to the conversation column.
    const user = this.findLatestUserMessage();
    if (!user) return null;
    return { element: this.findUserTurn(user), position: "after" };
  }

  getAboveComposerSlot(): MountTarget | HTMLElement | null {
    // Create the dedicated overlay wrapper that AdWidget.destroy() already expects
    const existingPortal = this.qs<HTMLElement>("[data-above-composer-portal='true']");
    if (existingPortal) {
      existingPortal.style.position = "relative";
      return { element: existingPortal, position: "append" };
    }

    // For platforms without an existing portal, create one positioned relative
    const input = this.qs<HTMLElement>(this.config.promptInputSelector);
    if (!input) return null;
    const portal = document.createElement("div");
    portal.setAttribute("data-above-composer-portal", "true");
    portal.style.position = "relative";
    portal.style.zIndex = "40";
    portal.style.pointerEvents = "none";
    // Insert the portal where the input's parent is positioned
    const parent = input.parentElement || input;
    parent.insertBefore(portal, input);
    return { element: portal, position: "append" };
  }
}
