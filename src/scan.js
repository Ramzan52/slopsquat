import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { extractPackageRefs, lineAt, packageFromToken } from "./extract.js";
import { inspectName } from "./inspect.js";
import { mapPool } from "./pool.js";
import { applyRegistry, lookupRegistry } from "./registry.js";

const MAX_NAMES = 2000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_DEPTH = 12;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  "out",
  "vendor",
  ".turbo",
  ".cache",
]);

const SKIP_FILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
]);

const ALLOWED_EXT = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".md",
  ".mdx",
  ".mdc",
  ".yml",
  ".yaml",
  ".json",
  ".txt",
  ".cursorrules",
]);

const FIELD_SOURCE = {
  dependencies: "dependency",
  devDependencies: "devDependency",
  optionalDependencies: "optionalDependency",
  peerDependencies: "peerDependency",
};

const VERDICT_RANK = { critical: 3, high: 2, medium: 1 };

function allowedFile(name) {
  if (name.endsWith(".min.js") || SKIP_FILES.has(name)) return false;
  if (name === ".cursorrules" || name.endsWith(".cursorrules")) return true;
  return ALLOWED_EXT.has(path.extname(name).toLowerCase());
}

function normalizeIgnore(ignore) {
  const set = new Set();
  const list = ignore instanceof Set ? ignore : ignore || [];
  for (const item of list) {
    const inspected = inspectName(item);
    if (inspected.verdict !== "invalid") set.add(inspected.name);
  }
  return set;
}

function addManifest(text, file, add) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return `${file}: package.json could not be parsed`;
  }
  if (!json || typeof json !== "object") return null;
  for (const [field, source] of Object.entries(FIELD_SOURCE)) {
    const bucket = json[field];
    if (!bucket || typeof bucket !== "object") continue;
    for (const [dep, spec] of Object.entries(bucket)) {
      const needle = `"${dep}"`;
      const index = text.indexOf(needle);
      const line = index === -1 ? 1 : lineAt(text, index);
      add(dep, { file, line, source });
      if (typeof spec === "string" && spec.startsWith("npm:")) {
        const alias = packageFromToken(spec);
        if (alias) add(alias, { file, line, source: "alias" });
      }
    }
  }
  return null;
}

export async function scanProject(dir, options = {}) {
  const root = path.resolve(dir);
  const rootStat = await stat(root);
  const scanRoot = rootStat.isDirectory() ? root : path.dirname(root);
  const ignoreSet = normalizeIgnore(options.ignore);
  const byName = new Map();
  const warnings = [];
  let truncated = false;

  function add(raw, location) {
    if (truncated) return;
    const inspected = inspectName(raw);
    if (inspected.verdict === "invalid" || ignoreSet.has(inspected.name)) return;
    let entry = byName.get(inspected.name);
    if (!entry) {
      if (byName.size >= MAX_NAMES) {
        truncated = true;
        return;
      }
      entry = { ...inspected, locations: [] };
      byName.set(inspected.name, entry);
    }
    const id = `${location.file}:${location.line}:${location.source}`;
    if (entry.locations.some((item) => `${item.file}:${item.line}:${item.source}` === id)) return;
    entry.locations.push(location);
  }

  async function visit(file) {
    const base = path.basename(file);
    if (!allowedFile(base)) return;
    let text;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) return;
      text = await readFile(file, "utf8");
    } catch (error) {
      warnings.push(`${path.relative(scanRoot, file) || base}: ${error.message}`);
      return;
    }
    const relative = path.relative(scanRoot, file) || base;
    if (base === "package.json") {
      const warning = addManifest(text, relative, add);
      if (warning) warnings.push(warning);
    }
    for (const ref of extractPackageRefs(text)) {
      add(ref.name, { file: relative, line: lineAt(text, ref.index), source: ref.source });
    }
  }

  async function walk(folder, depth) {
    if (depth > MAX_DEPTH) return;
    const entries = await readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        await visit(full);
      }
    }
  }

  if (rootStat.isDirectory()) await walk(root, 0);
  else await visit(root);

  let results = [...byName.values()];
  if (options.live) {
    results = await mapPool(results, 8, async (result) => {
      if (result.verdict === "builtin") return result;
      const registry = await lookupRegistry(result.name, options);
      return applyRegistry(result, registry, { flagUnpublished: true });
    });
  }

  const findings = results
    .filter((result) => result.verdict === "medium" || result.verdict === "high" || result.verdict === "critical")
    .sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict] || a.name.localeCompare(b.name));

  return { directory: root, checked: results.length, truncated, warnings, findings };
}
