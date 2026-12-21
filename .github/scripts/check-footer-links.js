#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const scriptDir = path.resolve(__dirname);
const clientRoot = path.resolve(scriptDir, "..", "..", "client");
const scanRoots = [
  path.join(clientRoot, "app"),
  path.join(clientRoot, "components"),
];

const SOURCE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx"]);

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (SOURCE_EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function normalizeRoute(rawHref) {
  if (!rawHref.startsWith("/")) return null;
  if (rawHref.startsWith("//") || rawHref.startsWith("/api/") || rawHref.startsWith("/_next/")) {
    return null;
  }
  const clean = rawHref.split("#")[0].split("?")[0];
  return clean === "/" ? "/" : clean.replace(/\/+$/, "");
}

function routeExists(routePath) {
  if (routePath === "/") {
    return fs.existsSync(path.join(clientRoot, "app", "page.tsx"));
  }
  const segments = routePath.replace(/^\//, "").split("/");
  const exactPage = path.join(clientRoot, "app", ...segments, "page.tsx");
  if (fs.existsSync(exactPage)) return true;

  // Allow matching dynamic App Router segments (e.g. /chats/[chatId]/page.tsx)
  function walk(dir, idx) {
    if (!fs.existsSync(dir)) return false;
    if (idx === segments.length) {
      return fs.existsSync(path.join(dir, "page.tsx"));
    }
    const seg = segments[idx];
    if (walk(path.join(dir, seg), idx + 1)) return true;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && /^\[.+\]$/.test(entry.name)) {
        if (walk(path.join(dir, entry.name), idx + 1)) return true;
      }
    }
    return false;
  }

  return walk(path.join(clientRoot, "app"), 0);
}

const LINK_PATTERNS = [
  /href="(\/[^"{}]*)"/g,
  /href:\s*"(\/[^"{}]*)"/g,
  /router\.(?:push|replace)\(\s*"(\/[^"{}]*)"\s*\)/g,
];

const seen = new Map();
for (const rootDir of scanRoots) {
  for (const filePath of collectFiles(rootDir)) {
    const code = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(clientRoot, filePath);
    for (const pattern of LINK_PATTERNS) {
      for (const match of code.matchAll(pattern)) {
        const route = normalizeRoute(match[1]);
        if (!route) continue;
        if (!seen.has(route)) seen.set(route, new Set());
        seen.get(route).add(rel);
      }
    }
  }
}

const missing = [];
for (const [route, sources] of seen.entries()) {
  if (!routeExists(route)) {
    missing.push({ route, sources: [...sources] });
  }
}

if (missing.length > 0) {
  console.error("Broken internal routes detected:");
  for (const m of missing) {
    console.error(`  ${m.route} (referenced in: ${m.sources.join(", ")})`);
  }
  process.exit(1);
}

console.log(`OK: ${seen.size} internal routes verified across client/app and client/components.`);
