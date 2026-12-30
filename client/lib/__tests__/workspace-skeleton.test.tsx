import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspaceSkeleton } from "../../components/shell/WorkspaceSkeleton";
import AppLoading from "../../app/loading";
import ChatsLoading from "../../app/chats/loading";
import NotesLoading from "../../app/notes/loading";
import SettingsLoading from "../../app/settings/loading";
import { RouteProgressBar } from "../../components/shell/RouteProgressBar";

describe("WorkspaceSkeleton", () => {
  it("renders the rail, mobile dock, sidebar list, headers, and message canvas placeholders", () => {
    const html = renderToStaticMarkup(<WorkspaceSkeleton label="Loading workspace" />);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Loading workspace"');
    expect(html).toContain('data-testid="skeleton-rail"');
    expect(html).toContain("w-14");
    expect(html).toContain('data-testid="skeleton-mobile-dock"');
    expect(html).toContain('data-testid="skeleton-sidebar"');
    expect(html).toContain("md:w-80");
    expect(html).toContain('data-testid="skeleton-sidebar-header"');
    expect(html).toContain("h-14");
    expect(html).toContain('data-testid="skeleton-canvas"');
    expect(html).toContain('data-testid="skeleton-canvas-header"');
    expect(html).toContain('data-testid="skeleton-composer"');
    expect(html).toContain('data-testid="skeleton-message-incoming"');
    expect(html).toContain('data-testid="skeleton-message-outgoing"');

    const chatRows = html.match(/data-testid="skeleton-chat-row"/g) ?? [];
    expect(chatRows.length).toBeGreaterThanOrEqual(6);
    expect(chatRows.length).toBeLessThanOrEqual(8);
  });

  it("respects reduced motion and uses light/dark hairline styling without progress bars or spinners", () => {
    const html = renderToStaticMarkup(<WorkspaceSkeleton />);

    expect(html).toContain("animate-pulse");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain("bg-[#F3F4F6]");
    expect(html).toContain("dark:bg-[#080C14]");
    expect(html).toContain("border-slate-900/[0.08]");
    expect(html).toContain("dark:border-white/[0.07]");

    expect(html).not.toContain('role="progressbar"');
    expect(html).not.toContain("animate-spin");
    expect(html).not.toContain("purple");
    expect(html).not.toContain("\u2014");
  });

  it("wires WorkspaceSkeleton into route loading screens and disables RouteProgressBar", () => {
    const screens = [
      renderToStaticMarkup(<AppLoading />),
      renderToStaticMarkup(<ChatsLoading />),
      renderToStaticMarkup(<NotesLoading />),
      renderToStaticMarkup(<SettingsLoading />),
    ];

    for (const html of screens) {
      expect(html).toContain('data-testid="workspace-skeleton"');
      expect(html).toContain("motion-reduce:animate-none");
      expect(html).not.toContain('role="progressbar"');
      expect(html).not.toContain("animate-spin");
    }

    const barHtml = renderToStaticMarkup(<RouteProgressBar />);
    expect(barHtml).toBe("");
  });
});
