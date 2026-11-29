// scripts/check.js — zero-dependency sanity check (run with: npm run check)
// 1. Every .js file parses.  2. Every file the manifest references exists.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
let failed = false;
const fail = (msg) => { failed = true; console.error("✗ " + msg); };

const jsFiles = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".js")) jsFiles.push(full);
  }
})(root);

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (e) {
    fail(`${path.relative(root, file)} does not parse:\n${e.stderr}`);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const refs = [
  manifest.background && manifest.background.service_worker,
  manifest.action && manifest.action.default_popup,
  manifest.options_ui && manifest.options_ui.page,
  ...Object.values((manifest.action && manifest.action.default_icon) || {}),
  ...Object.values(manifest.icons || {}),
  ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ...(manifest.web_accessible_resources || []).flatMap((w) => w.resources).filter((r) => !r.includes("*"))
].filter(Boolean);

for (const ref of refs) {
  if (!fs.existsSync(path.join(root, ref))) fail(`manifest references missing file: ${ref}`);
}

// Assets referenced from content.js (memes) must exist too.
const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
for (const m of content.matchAll(/"((?:memes|icons)\/[^"]+)"/g)) {
  if (!fs.existsSync(path.join(root, m[1]))) fail(`content.js references missing asset: ${m[1]}`);
}

if (failed) process.exit(1);
console.log(`✓ ${jsFiles.length} scripts parse, ${refs.length} manifest references resolve`);
