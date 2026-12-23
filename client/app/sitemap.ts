import type { MetadataRoute } from "next";

const BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://uqzera.vercel.app").replace(/\/$/, "");

const LAST_MODIFIED = new Date("2025-01-01");

const PUBLIC_ROUTES = [
  "",
  "/legal/privacy",
  "/legal/terms",
  "/legal/cookies",
  "/legal/dpa",
  "/legal/subprocessors",
  "/legal/security",
  "/legal/status",
  "/legal/contact",
  "/legal/data-request",
  "/legal/unsubscribe",
  "/legal/licenses",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map((route) => ({
    url: `${BASE_URL}${route}`,
    lastModified: LAST_MODIFIED,
    changeFrequency: route === "" ? "yearly" : "weekly" as const,
    priority: route === "" ? 1 : 0.5,
  }));
}
