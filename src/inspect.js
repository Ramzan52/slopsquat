import { builtinModules } from "node:module";
import { damerau } from "./distance.js";
import { canonicalize, compact, mapConfusables } from "./normalize.js";
import { KNOWN_SCOPES, POPULAR_PACKAGES, POPULAR_SET } from "./popular.js";

const SUFFIXES = new Set(["js", "npm", "lib", "utils", "util", "package", "pkg", "official", "sdk", "plugin", "plugins"]);

const BUILTINS = new Set();
for (const name of builtinModules) {
  BUILTINS.add(name.startsWith("node:") ? name.slice(5) : name);
}

function unscopedLabel(name) {
  return name.startsWith("@") ? name.slice(name.indexOf("/") + 1) : name;
}

function preferCanonical(current, next) {
  if (!current) return next;
  const score = (name) => {
    const label = unscopedLabel(name);
    const folded = compact(mapConfusables(canonicalize(label)));
    const separatorPenalty = label === folded ? 0 : 20;
    const scopePenalty = name.startsWith("@") ? 5 : 0;
    return separatorPenalty + scopePenalty + name.length;
  };
  return score(next) < score(current) ? next : current;
}

const COMPACT_TO_NAME = new Map();
for (const fullName of POPULAR_PACKAGES) {
  const label = unscopedLabel(fullName);
  if (label.length < 3) continue;
  const key = compact(mapConfusables(canonicalize(label)));
  const candidate = POPULAR_SET.has(label) ? label : fullName;
  COMPACT_TO_NAME.set(key, preferCanonical(COMPACT_TO_NAME.get(key), candidate));
}

function empty(name, verdict) {
  return { name, verdict, matches: [], registry: null, locations: [] };
}

function hit(verdict, kind, popular, distance) {
  return { verdict, matches: [{ kind, popular, distance }] };
}

export function builtinName(name) {
  const bare = name.startsWith("node:") ? name.slice(5) : name;
  const top = bare.split("/")[0];
  return BUILTINS.has(top) ? top : null;
}

function affixHit(compactMapped) {
  let best = null;
  for (const [popCompact, canonical] of COMPACT_TO_NAME) {
    if (popCompact.length < 3 || compactMapped.length <= popCompact.length) continue;
    if (!compactMapped.startsWith(popCompact)) continue;
    const suffix = compactMapped.slice(popCompact.length);
    if (!SUFFIXES.has(suffix)) continue;
    if (!best || popCompact.length > best.length) best = { canonical, length: popCompact.length };
  }
  return best ? best.canonical : null;
}

function editHits(compactMapped) {
  if (compactMapped.length < 5) return [];
  const maxDist = compactMapped.length >= 12 ? 2 : 1;
  const found = [];
  for (const [popCompact, canonical] of COMPACT_TO_NAME) {
    if (popCompact.length < 4) continue;
    if (Math.abs(popCompact.length - compactMapped.length) > maxDist) continue;
    if (popCompact === compactMapped) continue;
    const distance = damerau(compactMapped, popCompact);
    if (distance > 0 && distance <= maxDist) {
      found.push({
        canonical,
        distance,
        gap: Math.abs(popCompact.length - compactMapped.length),
      });
    }
  }
  found.sort((a, b) => a.distance - b.distance || a.gap - b.gap || a.canonical.localeCompare(b.canonical));
  const best = found[0]?.distance;
  if (best == null) return [];
  return found.filter((item) => item.distance === best).slice(0, 3);
}

export function matchTarget(rawTarget) {
  const lower = canonicalize(rawTarget);
  if (!lower || lower.startsWith("@") || lower.includes("/")) return null;
  if (POPULAR_SET.has(lower)) return null;

  const mapped = mapConfusables(lower);
  if (POPULAR_SET.has(mapped) && mapped !== lower) return hit("critical", "confusable", mapped, null);

  const compactLower = compact(lower);
  const compactMapped = compact(mapped);
  const compactHit = COMPACT_TO_NAME.get(compactMapped);
  if (compactHit) {
    const label = canonicalize(unscopedLabel(compactHit));
    if (lower !== label) {
      const labelCompact = compact(label);
      if (compactLower === labelCompact) return hit("high", "separator", compactHit, null);
      if (compactMapped === labelCompact && compactLower !== labelCompact) {
        return hit("critical", "confusable", compactHit, null);
      }
    }
  }

  const affix = affixHit(compactMapped);
  if (affix) return hit("high", "affix", affix, null);

  const edits = editHits(compactMapped);
  if (edits.length === 0) return null;
  const changed = mapped !== lower;
  const verdict = changed ? "critical" : edits[0].distance === 1 ? "high" : "medium";
  const kind = changed ? "confusable" : "edit-distance";
  return {
    verdict,
    matches: edits.map((item) => ({ kind, popular: item.canonical, distance: item.distance })),
  };
}

function scopeSquat(lower) {
  if (!lower.startsWith("@")) return null;
  const slash = lower.indexOf("/");
  if (slash <= 1) return null;
  const scope = lower.slice(1, slash);
  const unscoped = lower.slice(slash + 1);
  if (!unscoped || unscoped.includes("/") || unscoped.length < 5) return null;
  if (!POPULAR_SET.has(unscoped) || KNOWN_SCOPES.has(scope) || POPULAR_SET.has(lower)) return null;
  return { kind: "scope", popular: unscoped, distance: null };
}

export function inspectName(raw) {
  const name = String(raw ?? "").trim();
  if (!name || /\s/.test(name) || name.length > 214) return empty(name, "invalid");

  const lower = canonicalize(name);
  if (builtinName(lower)) return empty(lower, "builtin");
  if (POPULAR_SET.has(lower)) return empty(lower, "known");

  const target = lower.startsWith("@") ? lower.slice(lower.indexOf("/") + 1) : lower;
  const lookalike = target ? matchTarget(target) : null;
  if (lookalike) return { name: lower, verdict: lookalike.verdict, matches: lookalike.matches, registry: null, locations: [] };

  const scope = scopeSquat(lower);
  if (scope) return { name: lower, verdict: "medium", matches: [scope], registry: null, locations: [] };

  return empty(lower, "ok");
}
