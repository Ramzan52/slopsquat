#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { inspectName } from "./inspect.js";
import { formatCheck, formatScan, checkJSON, scanJSON, exitCode } from "./format.js";
import { mapPool } from "./pool.js";
import { applyRegistry, lookupRegistry } from "./registry.js";
import { scanProject } from "./scan.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const HELP = `slopsquat ${pkg.version}
Flag npm names that look like popular packages before you install them.

Usage
  slopsquat <name> [name...] [--offline] [--json]
  slopsquat scan [dir] [--live] [--json] [--ignore a,b]

A name check queries the npm registry unless you pass --offline.
scan stays on this machine unless you pass --live.

Exit codes
  0  nothing to review
  1  at least one name needs review
  2  invalid usage
`;

function parseArgs(argv) {
  const positionals = [];
  const ignore = [];
  let json = false;
  let live;
  let help = false;
  let version = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "--json") json = true;
    else if (arg === "--live") live = true;
    else if (arg === "--offline") live = false;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--version" || arg === "-V") version = true;
    else if (arg === "--ignore") {
      const value = argv[i + 1];
      if (!value) return { error: "--ignore needs a comma-separated list" };
      i += 1;
      ignore.push(...value.split(","));
    } else if (arg.startsWith("--ignore=")) ignore.push(...arg.slice("--ignore=".length).split(","));
    else if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    else positionals.push(arg);
  }
  return { positionals, json, live, help, version, ignore };
}

async function enrich(results) {
  return mapPool(results, 6, async (result) => {
    if (result.verdict === "invalid" || result.verdict === "builtin") return result;
    const registry = await lookupRegistry(result.name);
    return applyRegistry(result, registry, { flagUnpublished: true });
  });
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    process.stderr.write(`slopsquat: ${parsed.error}\n`);
    process.exit(2);
  }
  if (parsed.version) {
    process.stdout.write(`${pkg.version}\n`);
    process.exit(0);
  }
  if (parsed.help || parsed.positionals.length === 0) {
    process.stdout.write(HELP);
    process.exit(parsed.help ? 0 : 2);
  }

  const color = Boolean(process.stdout.isTTY && !process.env.NO_COLOR);
  if (parsed.positionals[0] === "scan") {
    if (parsed.positionals.length > 2) {
      process.stderr.write("slopsquat: scan accepts one folder\n");
      process.exit(2);
    }
    const dir = parsed.positionals[1] || ".";
    try {
      const report = await scanProject(dir, { live: parsed.live === true, ignore: parsed.ignore });
      process.stdout.write(parsed.json ? scanJSON(report) : formatScan(report, { color }));
      process.exit(report.findings.length ? 1 : 0);
    } catch (error) {
      const missing = error?.code === "ENOENT";
      process.stderr.write(missing ? `slopsquat: folder not found: ${dir}\n` : `slopsquat: ${error?.message || "scan failed"}\n`);
      process.exit(2);
    }
  }

  const results = parsed.positionals.map((name) => inspectName(name));
  const enriched = parsed.live === false ? results : await enrich(results);
  process.stdout.write(parsed.json ? checkJSON(enriched) : formatCheck(enriched, { color }));
  process.exit(exitCode(enriched));
}

main();
