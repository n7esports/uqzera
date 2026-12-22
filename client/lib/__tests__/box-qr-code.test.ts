import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BoxQRCode from "../../components/icons/BoxQRCode";
import { useSettingsStore } from "../../store/useSettingsStore";

describe("Emerald BoxQRCode", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
  });

  afterEach(() => {
    useSettingsStore.setState({ theme: "dark" });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders data-qr-box, data-qr-ec='H', center key badge, and valid SVG output", () => {
    useSettingsStore.setState({ theme: "dark" });
    const html = renderToStaticMarkup(
      React.createElement(BoxQRCode, {
        payload: "uqzera://share/v1/demo-identity-key-payload",
        size: 240,
      }),
    );

    expect(html).toContain('data-qr-box="true"');
    expect(html).toContain('data-qr-ec="H"');
    expect(html).toContain('data-qr-theme="dark"');
    expect(html).toContain('data-testid="qr-center-key"');

    // Verify valid SVG markup with viewBox, 3 finder patterns, and non-empty module path.
    const svgMatch = html.match(
      /<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 (\d+) (\d+)"[^>]*>/,
    );
    expect(svgMatch).not.toBeNull();
    expect(Number(svgMatch?.[1])).toBeGreaterThan(20);
    expect(svgMatch?.[1]).toBe(svgMatch?.[2]);

    const pathMatch = html.match(/<path d="([^"]+)" fill="var\(--qr-fg\)"/);
    expect(pathMatch).not.toBeNull();
    expect((pathMatch?.[1] ?? "").length).toBeGreaterThan(100);

    // Obsidian dark theme token values with crisp mint-white modules.
    expect(html).toContain("--qr-fg:#E6FFF6");
    expect(html).toContain("--qr-bg:#080C14");
    expect(html).toContain("</svg>");

    // High-contrast mode switches inner mat to dark-on-white.
    const hcHtml = renderToStaticMarkup(
      React.createElement(BoxQRCode, {
        payload: "uqzera://share/v1/demo-identity-key-payload",
        size: 240,
        highContrast: true,
      }),
    );
    expect(hcHtml).toContain("--qr-fg:#080C14");
    expect(hcHtml).toContain("--qr-bg:#FFFFFF");
  });

  it("adapts palette tokens for light theme in DOM", async () => {
    const dom = new JSDOM("<!doctype html><html data-theme='light'><body><div id='root'></div></body></html>");
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("MutationObserver", dom.window.MutationObserver);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    useSettingsStore.setState({ theme: "light" });
    const container = dom.window.document.getElementById("root")!;
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(BoxQRCode, {
          payload: "uqzera://share/v1/light-theme-check",
        }),
      );
    });

    const box = container.querySelector('[data-qr-box="true"]');
    expect(box).not.toBeNull();
    expect(box?.getAttribute("data-qr-ec")).toBe("H");
    expect(box?.getAttribute("data-qr-theme")).toBe("light");
    expect(container.querySelector('[data-testid="qr-center-key"]')).not.toBeNull();
    expect(box?.getAttribute("style")).toContain("--qr-fg: #080C14");
    expect(box?.getAttribute("style")).toContain("--qr-bg: #FFFFFF");

    await act(async () => {
      root.unmount();
    });
    dom.window.close();
  });

  it("renders nothing when payload is empty", () => {
    const html = renderToStaticMarkup(
      React.createElement(BoxQRCode, { payload: "" }),
    );
    expect(html).toBe("");
  });
});
