import { POPULAR_PACKAGES } from "./popular.js";

const LABELS = {
  critical: "CRITICAL",
  high: "HIGH",
  medium: "MEDIUM",
  known: "OK",
  builtin: "BUILTIN",
  ok: "OK",
  invalid: "INVALID",
};

const COLORS = {
  critical: "31",
  high: "33",
  medium: "35",
  known: "32",
  builtin: "36",
  ok: "32",
  invalid: "31",
};

function paint(enabled, verdict, text) {
  if (!enabled) return text;
  const code = COLORS[verdict];
  if (!code) return text;
  return `\u001b[${code}m${text}\u001b[0m`;
}

function reason(match) {
  if (match.kind === "confusable") return `Uses characters that look like ${match.popular}.`;
  if (match.kind === "separator") return `Matches ${match.popular} when separators are removed.`;
  if (match.kind === "affix") return `Adds a common suffix to ${match.popular}.`;
  if (match.kind === "edit-distance") {
    return match.distance === 1 ? `1 edit from ${match.popular}.` : `${match.distance} edits from ${match.popular}.`;
  }
  if (match.kind === "scope") return `Scope reuses the popular package ${match.popular}. Confirm the publisher.`;
  if (match.kind === "unpublished") return "This name is not on the npm registry.";
  if (match.kind === "security-hold") return "npm has a security hold on this package (HTTP 451).";
  if (match.kind === "security-placeholder") return "npm replaced this package with the 0.0.1-security placeholder.";
  return null;
}

function summary(result) {
  if (result.verdict === "known") return "Widely used package name.";
  if (result.verdict === "builtin") return "Node.js built-in module.";
  if (result.verdict === "invalid") return "Not a package name.";
  if (result.verdict === "ok") return `No close match among ${POPULAR_PACKAGES.length} curated package names.`;
  return null;
}

function agePhrase(registry) {
  const day = registry.created.slice(0, 10);
  if (registry.ageDays <= 0) return `First published today (${day}).`;
  if (registry.ageDays === 1) return `First published 1 day ago (${day}).`;
  return `First published ${registry.ageDays} days ago (${day}).`;
}

function registryLines(registry) {
  if (!registry || registry.securityHold || registry.exists === false) return [];
  if (registry.error && registry.exists == null) return [`Registry check failed (${registry.error}).`];
  if (!registry.exists) return [];
  const lines = [];
  if (registry.created && registry.ageDays != null) lines.push(agePhrase(registry));
  else lines.push("On the npm registry.");
  if (typeof registry.downloads === "number") {
    lines.push(`${registry.downloads.toLocaleString("en-US")} downloads in the last week.`);
  }
  return lines;
}

export function formatResult(result, { color = false } = {}) {
  const label = LABELS[result.verdict] || result.verdict.toUpperCase();
  const lines = [`${paint(color, result.verdict, label.padEnd(8))} ${result.name || "(empty)"}`];
  const reasons = result.matches.map(reason).filter(Boolean);
  if (reasons.length === 0) {
    const line = summary(result);
    if (line) lines.push(`  ${line}`);
  } else {
    for (const line of reasons) lines.push(`  ${line}`);
  }
  for (const line of registryLines(result.registry)) lines.push(`  ${line}`);
  for (const location of result.locations || []) {
    lines.push(`  ${location.file}:${location.line} ${location.source}`);
  }
  return lines.join("\n");
}

export function formatCheck(results, options) {
  return `${results.map((result) => formatResult(result, options)).join("\n\n")}\n`;
}

export function formatScan(report, options) {
  const lines = [`Checked ${report.checked} package names in ${report.directory}`];
  if (report.truncated) lines.push("Stopped after 2000 names.");
  for (const warning of report.warnings || []) lines.push(warning);
  if (report.findings.length === 0) {
    lines.push("", "No names need review.");
    return `${lines.join("\n")}\n`;
  }
  lines.push("", report.findings.map((result) => formatResult(result, options)).join("\n\n"));
  return `${lines.join("\n")}\n`;
}

export function checkJSON(results) {
  return `${JSON.stringify({ results }, null, 2)}\n`;
}

export function scanJSON(report) {
  return `${JSON.stringify(
    {
      directory: report.directory,
      checked: report.checked,
      truncated: report.truncated,
      warnings: report.warnings,
      results: report.findings,
    },
    null,
    2,
  )}\n`;
}

export function exitCode(results) {
  if (results.some((result) => result.verdict === "medium" || result.verdict === "high" || result.verdict === "critical")) {
    return 1;
  }
  if (results.some((result) => result.verdict === "invalid")) return 2;
  return 0;
}
