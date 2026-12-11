#!/usr/bin/env node
// Updates every direct dependency to its newest stable release, pinned exactly.
// Releases younger than the cooldown are skipped (supply-chain protection: most
// malicious npm releases are found and unpublished within hours or days).
//   npm run deps:update                 # 3-day cooldown
//   npm run deps:update -- --cooldown=0 # security fix: take the newest release now
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const arg = process.argv.find((a) => a.startsWith("--cooldown="));
const cooldownDays = arg ? Number(arg.split("=")[1]) : 3;
const cutoff = Date.now() - cooldownDays * 86_400_000;
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

const npm = (...args) => execFileSync("npm", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const isStable = (v) => /^\d+\.\d+\.\d+$/.test(v);
const cmp = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

function pick(name) {
  const times = JSON.parse(npm("view", name, "time", "--json"));
  const latestTag = JSON.parse(npm("view", name, "dist-tags.latest", "--json"));
  const candidates = Object.entries(times)
    .filter(([v, t]) => isStable(v) && cmp(v, latestTag) <= 0 && Date.parse(t) <= cutoff)
    .map(([v]) => v)
    .toSorted(cmp);
  return { chosen: candidates.at(-1), latest: latestTag };
}

for (const [field, flag] of [["dependencies", "--save-prod"], ["devDependencies", "--save-dev"]]) {
  const specs = [];
  for (const [name, current] of Object.entries(pkg[field] ?? {})) {
    const { chosen, latest } = pick(name);
    if (!chosen) {
      console.log(`  ${name}: no release older than ${cooldownDays} days, kept ${current}`);
      continue;
    }
    if (chosen !== latest) console.log(`  ${name}: ${latest} is in cooldown, using ${chosen}`);
    if (chosen !== current) {
      console.log(`  ${name}: ${current} -> ${chosen}`);
      specs.push(`${name}@${chosen}`);
    }
  }
  if (specs.length > 0) npm("install", flag, "--save-exact", ...specs);
}

console.log("\nnpm audit:");
try {
  console.log(npm("audit", "--audit-level=low"));
} catch {
  console.error("npm audit reported vulnerabilities. Review before committing.");
  process.exitCode = 1;
}
console.log("Next: npm run check && npm run build && npm run security");
