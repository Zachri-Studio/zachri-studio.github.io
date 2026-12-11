// Pages check: app-ads.txt has the lines the ad networks need, and internal links resolve.
// No dependencies, no network: `node .github/check.mjs`. Used locally and in CI.
// Lives in .github/ so GitHub Pages doesn't publish it. Same script in both Pages repos;
// only PAGES_URL differs.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PAGES_URL = "https://zachri-studio.github.io/"; // where this repo is published
const PAGES_HOST = "zachri-studio.github.io"; // the org's only Pages host
// Other repos published under PAGES_URL (project sites). Links into them can't be checked offline.
const OTHER_PAGES = ["/penalti-football-quiz/"];

// Lines app-ads.txt must contain (AdMob and Unity LevelPlay / ironSource, our publisher ids).
const REQUIRED_ADS_LINES = [
  "OWNERDOMAIN=zachristudio.com",
  "google.com, pub-1843145536811780, DIRECT, f08c47fec0942fa0",
  "ironsrc.com, 706015, DIRECT",
];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const fail = (file, msg) => problems.push(`${file}: ${msg}`);

// ---- app-ads.txt ----
const adsFile = join(ROOT, "app-ads.txt");
if (!existsSync(adsFile)) fail("app-ads.txt", "missing");
else {
  const lines = readFileSync(adsFile, "utf8").split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim());
  const seen = new Set();
  lines.forEach((line, i) => {
    if (!line) return;
    const ok =
      /^(OWNERDOMAIN|MANAGERDOMAIN|CONTACT|SUBDOMAIN|INVENTORYPARTNERDOMAIN)=\S+$/i.test(line) ||
      /^[a-z0-9.-]+\.[a-z]{2,}\s*,\s*[^,\s]+\s*,\s*(DIRECT|RESELLER)(\s*,\s*[^,\s]+)?$/i.test(line);
    if (!ok) fail("app-ads.txt", `line ${i + 1} is not a valid record: "${line}"`);
    const key = line.replace(/\s+/g, "").toLowerCase();
    if (seen.has(key)) fail("app-ads.txt", `line ${i + 1} is a duplicate: "${line}"`);
    seen.add(key);
  });
  const norm = (l) => l.replace(/\s+/g, "").toLowerCase();
  const have = new Set(lines.map(norm));
  for (const req of REQUIRED_ADS_LINES) if (!have.has(norm(req))) fail("app-ads.txt", `missing required line "${req}"`);
}

// ---- Internal links in .html and .md ----
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    if (n.startsWith(".") || n === "node_modules" || n === "_site") return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
const sources = files(ROOT).filter((f) => /\.(html|md)$/.test(f));

// URL path inside this site -> file, the way GitHub Pages (Jekyll) serves it.
function resolve(path) {
  const file = join(ROOT, decodeURIComponent(path));
  if (!file.startsWith(ROOT)) return false;
  const candidates = [file, `${file}.html`, `${file}.md`, join(file, "index.html"), join(file, "index.md"), join(file, "README.md")];
  if (file.endsWith(".html")) candidates.push(file.replace(/\.html$/, ".md"));
  return candidates.some((c) => existsSync(c) && statSync(c).isFile());
}

const base = new URL(PAGES_URL);
let checked = 0;
for (const file of sources) {
  const rel = relative(ROOT, file);
  const text = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const urls = new Set([
    ...[...text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]),
    ...(file.endsWith(".md") ? [...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map((m) => m[1]) : []),
    // Absolute URLs anywhere else: plain text in Markdown, meta content="", JSON-LD
    ...[...text.matchAll(/https?:\/\/[^\s"'<>()\[\]{}`]+/gi)].map((m) => m[0].replace(/[.,;:!?*_]+$/, "")),
  ]);
  // Page URL: /privacy.md is served at /privacy, /index.html at /
  const pageUrl = new URL(rel.replace(/(^|\/)index\.html$/, "$1").replace(/\.(md|html)$/, ""), base);
  for (const url of urls) {
    if (!url || url.startsWith("#") || /^(mailto|tel|data|javascript):/i.test(url)) continue;
    let u;
    try {
      u = new URL(url, pageUrl);
    } catch {
      fail(rel, `bad URL "${url}"`);
      continue;
    }
    if (u.hostname.endsWith(".github.io") && u.hostname !== PAGES_HOST) {
      fail(rel, `"${url}" points at ${u.hostname}, which isn't the org's Pages host (${PAGES_HOST})`);
      continue;
    }
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) continue; // external: not checked offline
    if (OTHER_PAGES.some((p) => u.pathname.startsWith(p))) continue; // another repo's Pages site
    checked++;
    if (!resolve("/" + u.pathname.slice(base.pathname.length))) fail(rel, `broken link "${url}"`);
  }
}

if (problems.length) {
  console.error(`Pages check failed (${problems.length}):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`Pages check passed: app-ads.txt ok, ${checked} internal links in ${sources.length} files.`);
