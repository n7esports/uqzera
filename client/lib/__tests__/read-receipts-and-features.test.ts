import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoubleTickReadIcon } from "../../components/icons/outline/DoubleTickReadIcon";
import MessageBubble from "../../components/MessageBubble";
import { advanceMessageStatus } from "../../store/useChatStore";
import { notifyIncomingMessage } from "../notifications";

describe("read receipts, blue ticks, and notifications", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("progresses message status monotonically and never downgrades read", () => {
    expect(advanceMessageStatus("queued", "sent")).toBe("sent");
    expect(advanceMessageStatus("queued", "relayAccepted")).toBe("relayAccepted");
    expect(advanceMessageStatus("sent", "delivered")).toBe("delivered");
    expect(advanceMessageStatus("delivered", "read")).toBe("read");
    // Out-of-order frames must never downgrade read -> delivered/sent/queued
    expect(advanceMessageStatus("read", "delivered")).toBe("read");
    expect(advanceMessageStatus("read", "sent")).toBe("read");
    expect(advanceMessageStatus("read", "queued")).toBe("read");
    expect(advanceMessageStatus("delivered", "sent")).toBe("delivered");
  });

  it("renders DoubleTickReadIcon cleanly without a stray dot", () => {
    const html = renderToStaticMarkup(React.createElement(DoubleTickReadIcon, { width: 15, height: 15 }));
    expect(html).not.toContain("<circle");
    expect(html).toContain("<path");
  });

  it("renders blue double-tick for read, muted double-tick for delivered, and crisp 12px clock SVG", () => {
    vi.stubGlobal("React", React);
    const baseMsg = {
      id: "m-1",
      chatId: "c-1",
      senderPubKey: "pk",
      content: "Hello",
      type: "text" as const,
      timestamp: 1_735_000_000_000,
      outgoing: true,
    };

    const readHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { ...baseMsg, status: "read" },
        isMe: true,
      }),
    );
    expect(readHtml).toContain('data-delivery-status="read"');
    expect(readHtml).toContain("text-[var(--tick-read)]");
    expect(readHtml).toContain('width="12" height="12" viewBox="0 0 12 12"');

    const deliveredHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { ...baseMsg, status: "delivered" },
        isMe: true,
      }),
    );
    expect(deliveredHtml).toContain('data-delivery-status="delivered"');
    expect(deliveredHtml).not.toContain("text-[var(--tick-read)]");
  });

  it("gates browser notifications on visibility/focus and permission state", async () => {
    const notifCtor = vi.fn();
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("Notification", Object.assign(notifCtor, { permission: "granted" }));

    // Visible + focused -> suppressed
    vi.stubGlobal("document", { visibilityState: "visible", hasFocus: () => true });
    expect(
      await notifyIncomingMessage({
        senderAlias: "Alice",
        preview: "hi",
        enabled: true,
      }),
    ).toBe(false);
    expect(notifCtor).not.toHaveBeenCalled();

    // Hidden + granted + enabled -> fires notification
    vi.stubGlobal("document", { visibilityState: "hidden", hasFocus: () => false });
    expect(
      await notifyIncomingMessage({
        senderAlias: "Alice",
        preview: "hi",
        enabled: true,
      }),
    ).toBe(true);
    expect(notifCtor).toHaveBeenCalledTimes(1);

    // Disabled -> suppressed
    expect(
      await notifyIncomingMessage({
        senderAlias: "Alice",
        preview: "hi",
        enabled: false,
      }),
    ).toBe(false);
  });
});
