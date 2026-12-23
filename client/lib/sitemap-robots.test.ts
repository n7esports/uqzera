import { describe, it, expect } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://uqzera.vercel.app";

describe("SEO: sitemap and robots", () => {
  it("sitemap returns valid absolute https:// URLs for real public routes only", () => {
    const map = sitemap();
    expect(map).toHaveLength(12);

    for (const entry of map) {
      expect(entry.url).toMatch(/^https:\/\//);
      expect(entry.url).toContain(BASE_URL.replace(/^https?:\/\//, ""));
      expect(typeof entry.lastModified).toBe("object");
      expect(["yearly", "weekly"]).includes(entry.changeFrequency);
      expect(typeof entry.priority).toBe("number");
    }
  });

  it("robots references /sitemap.xml and disallows /api/", () => {
    const r = robots();
    expect(r.rules).toBeDefined();
    expect(r.sitemap).toBe(`${BASE_URL}/sitemap.xml`);

    const apiDisallow = r.rules.find((rule: any) => rule.userAgent === "*");
    expect(apiDisallow).toBeDefined();
    expect(apiDisallow.disallow).toContain("/api/");
    expect(apiDisallow.disallow).toContain("/notes");
    expect(apiDisallow.disallow).toContain("/settings");
    expect(apiDisallow.disallow).not.toContain("/chats");
  });
});