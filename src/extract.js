const INSTALL_SUBS = new Set(["install", "i", "add", "update", "remove", "rm", "uninstall"]);
const FROM_RE = /\bfrom\s+['"]([^'"]+)['"]/g;
const REQUIRE_RE = /\brequire\s*\(\s*['"]([^'"]+)['"]/g;
const DYNAMIC_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]/g;
const SIDE_RE = /\bimport\s+['"]([^'"]+)['"]/g;
const CMD_RE = /(?:^|[^a-zA-Z0-9_])(npm|pnpm|yarn|bun|npx|bunx)\s+([^\n`)]*)/gi;

export function packageFromToken(token) {
  let value = token.trim().replace(/^['"]|['"]$/g, "").replace(/,$/, "");
  if (!value || value.startsWith("-") || value.startsWith(".") || value.startsWith("/")) return null;
  if (value.includes("://") || value.startsWith("git+") || value.startsWith("file:") || value.startsWith("workspace:") || value.startsWith("github:")) {
    return null;
  }
  if (value.startsWith("npm:")) value = value.slice(4);
  if (value.startsWith("@")) {
    const slash = value.indexOf("/");
    if (slash === -1) return null;
    const versionAt = value.indexOf("@", slash + 1);
    value = versionAt === -1 ? value : value.slice(0, versionAt);
  } else {
    const versionAt = value.indexOf("@");
    if (versionAt === 0) return null;
    value = versionAt === -1 ? value : value.slice(0, versionAt);
  }
  if (!value || /[\s:]/.test(value)) return null;
  return value;
}

export function specifierToPackage(spec) {
  if (!spec || /[?*\s]/.test(spec)) return null;
  if (spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("#") || spec.startsWith("node:") || spec.startsWith("file:") || spec.includes("://")) {
    return null;
  }
  if (spec.startsWith("@")) {
    const parts = spec.split("/");
    if (parts.length < 2 || !parts[1]) return null;
    return `${parts[0]}/${parts[1]}`;
  }
  const name = spec.split("/")[0];
  return name || null;
}

function allPackages(parts) {
  const names = [];
  for (const part of parts) {
    if (part === "--") break;
    if (part.startsWith("-")) continue;
    const name = packageFromToken(part);
    if (name) names.push(name);
  }
  return names;
}

function npxPackages(parts) {
  const names = [];
  let sawPackageFlag = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === "--package" && parts[i + 1]) {
      sawPackageFlag = true;
      const name = packageFromToken(parts[(i += 1)]);
      if (name) names.push(name);
      continue;
    }
    if (part.startsWith("--package=")) {
      sawPackageFlag = true;
      const name = packageFromToken(part.slice("--package=".length));
      if (name) names.push(name);
    }
  }
  if (sawPackageFlag) return names;
  for (const part of parts) {
    if (part === "--") break;
    if (part.startsWith("-")) continue;
    const name = packageFromToken(part);
    return name ? [name] : [];
  }
  return names;
}

export function parseCommand(tool, rest) {
  const parts = rest.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const command = tool.toLowerCase();
  if (command === "npx" || command === "bunx") return npxPackages(parts);
  if (!INSTALL_SUBS.has(parts[0])) return [];
  return allPackages(parts.slice(1));
}

export function extractPackageRefs(text) {
  const refs = [];
  const seen = new Set();
  const push = (name, index, source) => {
    if (!name) return;
    const key = `${source}:${index}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ name, index, source });
  };

  for (const re of [FROM_RE, REQUIRE_RE, DYNAMIC_RE, SIDE_RE]) {
    for (const match of text.matchAll(new RegExp(re.source, re.flags))) {
      push(specifierToPackage(match[1]), match.index, "import");
    }
  }
  for (const match of text.matchAll(new RegExp(CMD_RE.source, CMD_RE.flags))) {
    for (const name of parseCommand(match[1], match[2])) push(name, match.index, "install");
  }
  return refs;
}

export function lineAt(text, index) {
  let line = 1;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}
