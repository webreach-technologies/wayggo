// Builds the site and collects only the files that differ from what is on
// the server into dist-changed/, so an FTP upload doesn't have to resend the
// whole site (1,000+ pages and every image) after a small change.
//
//   npm run deploy-prep      build, then fill dist-changed/ with new/changed files
//   npm run deploy-confirm   run after uploading — records the upload as done
//   npm run deploy-baseline  record the current dist/ as "already on the server"
//
// "What is on the server" is tracked in .deploy-state.json (a content hash per
// file) and only moves forward on deploy-confirm. Until then every run keeps
// comparing against the last confirmed upload, so building twice before
// uploading can't lose the first batch of changes.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");
const changedDir = path.join(root, "dist-changed");
const stateFile = path.join(root, ".deploy-state.json");
const pendingFile = path.join(root, ".deploy-pending.json");

const mode = process.argv[2] ?? "prep";

/** Every file under dist/, as { "about/index.html": "<sha1>" } with forward slashes. */
function hashDist() {
  if (!fs.existsSync(distDir)) return null;
  const manifest = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const rel = path.relative(distDir, full).split(path.sep).join("/");
        manifest[rel] = createHash("sha1").update(fs.readFileSync(full)).digest("hex");
      }
    }
  };
  walk(distDir);
  return manifest;
}

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 1));
const count = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function kindOf(file) {
  if (file.endsWith(".html")) return "HTML pages";
  if (/\.(png|jpe?g|webp|avif|gif|svg|ico)$/i.test(file)) return "images";
  if (/\.(css|js)$/i.test(file)) return "CSS / JS";
  return "other files";
}

function printGroup(label, files) {
  console.log(`\n${label}: ${count(files.length, "file")}`);
  if (files.length === 0) return;
  const byKind = {};
  for (const file of files) (byKind[kindOf(file)] ??= []).push(file);
  for (const [kind, list] of Object.entries(byKind)) {
    console.log(`  ${kind}: ${list.length.toLocaleString("en-US")}`);
    for (const file of list.slice(0, 8)) console.log(`    ${file}`);
    if (list.length > 8) console.log(`    … and ${(list.length - 8).toLocaleString("en-US")} more`);
  }
}

if (mode === "baseline") {
  const manifest = hashDist();
  if (!manifest) {
    console.error("No dist/ folder to record. Run `npm run build` and upload it first.");
    process.exit(1);
  }
  writeJson(stateFile, manifest);
  fs.rmSync(pendingFile, { force: true });
  fs.rmSync(changedDir, { recursive: true, force: true });
  console.log(`Recorded ${count(Object.keys(manifest).length, "file")} in dist/ as already on the server.`);
  process.exit(0);
}

if (mode === "confirm") {
  const pending = readJson(pendingFile);
  if (!pending) {
    console.log("Nothing to confirm — run `npm run deploy-prep` first.");
    process.exit(0);
  }
  writeJson(stateFile, pending);
  fs.rmSync(pendingFile, { force: true });
  fs.rmSync(changedDir, { recursive: true, force: true });
  console.log("Upload recorded. The next deploy-prep compares against this build.");
  process.exit(0);
}

if (mode !== "prep") {
  console.error(`Unknown mode "${mode}". Use prep, confirm, or baseline.`);
  process.exit(1);
}

const uploaded = readJson(stateFile);
if (!uploaded) {
  console.error(
    "No record of what is on the server yet (.deploy-state.json is missing).\n" +
      "  • If the current dist/ is what you last uploaded: npm run deploy-baseline\n" +
      "  • Otherwise: npm run build, upload all of dist/, then npm run deploy-baseline"
  );
  process.exit(1);
}

const build = spawnSync("npm run build", { cwd: root, shell: true, stdio: "inherit" });
if (build.status !== 0) {
  console.error("\nBuild failed — nothing was prepared.");
  process.exit(build.status ?? 1);
}

const current = hashDist();
const added = [], changed = [], removed = [];
let unchanged = 0;
for (const [file, hash] of Object.entries(current)) {
  if (!(file in uploaded)) added.push(file);
  else if (uploaded[file] !== hash) changed.push(file);
  else unchanged++;
}
for (const file of Object.keys(uploaded)) if (!(file in current)) removed.push(file);

fs.rmSync(changedDir, { recursive: true, force: true });
for (const file of [...added, ...changed]) {
  const target = path.join(changedDir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(distDir, file), target);
}

console.log("\n──────── Deploy summary ────────");
printGroup("Changed", changed.sort());
printGroup("New", added.sort());
printGroup("Removed", removed.sort());
console.log(`\nSkipped (already on the server): ${count(unchanged, "file")}`);

if (added.length + changed.length + removed.length === 0) {
  fs.rmSync(pendingFile, { force: true });
  console.log("\nNothing to upload — the server is up to date.");
  process.exit(0);
}

writeJson(pendingFile, current);
console.log("\nNext steps:");
if (added.length + changed.length > 0) {
  console.log("  1. Upload the CONTENTS of frontend/dist-changed/ to the web root (overwrite).");
  console.log("     Turn on “show hidden files” in the FTP program so .htaccess is included.");
}
if (removed.length > 0) {
  console.log("  •  Delete the “Removed” files listed above from the server.");
}
console.log("  2. Then run: npm run deploy-confirm");
