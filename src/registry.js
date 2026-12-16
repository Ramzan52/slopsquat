const DAY_MS = 86_400_000;

export function registryUrl(name) {
  if (name.startsWith("@")) {
    const slash = name.indexOf("/");
    const scope = name.slice(1, slash);
    const pkg = name.slice(slash + 1);
    return `https://registry.npmjs.org/@${encodeURIComponent(scope)}%2f${encodeURIComponent(pkg)}`;
  }
  return `https://registry.npmjs.org/${encodeURIComponent(name)}`;
}

export function downloadsUrl(name) {
  return `https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(name)}`;
}

function blank(overrides) {
  return {
    checked: true,
    exists: null,
    created: null,
    ageDays: null,
    downloads: null,
    securityHold: false,
    securityPlaceholder: false,
    error: null,
    ...overrides,
  };
}

async function bodyText(res, maxBytes) {
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (packumentComplete(text)) break;
    }
    text += decoder.decode();
    try {
      await reader.cancel();
    } catch {
      // The body may already be finished.
    }
    return text;
  }
  if (typeof res.text === "function") {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  return "";
}

async function fetchMeta(name, { fetchImpl, timeoutMs, maxBytes }) {
  const res = await fetchImpl(registryUrl(name), {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "application/json" },
  });
  if (res.status === 404) return blank({ exists: false });
  if (res.status === 451) return blank({ exists: true, securityHold: true });
  if (!res.ok) return blank({ error: `registry returned ${res.status}` });
  const text = await bodyText(res, maxBytes);
  const parsed = parsePackument(text);
  return blank({ exists: true, created: parsed.created, securityPlaceholder: parsed.securityPlaceholder });
}

function packumentComplete(text) {
  const timeAt = text.search(/"time"\s*:\s*\{/);
  if (timeAt === -1) return false;
  const start = text.indexOf("{", timeAt);
  if (start === -1 || text.indexOf("}", start) === -1) return false;
  return /"dist-tags"\s*:\s*\{/.test(text);
}

function parsePackument(text) {
  let created = null;
  const timeAt = text.search(/"time"\s*:\s*\{/);
  if (timeAt !== -1) {
    const start = text.indexOf("{", timeAt);
    const end = start === -1 ? -1 : text.indexOf("}", start);
    if (start !== -1 && end !== -1) {
      const match = text.slice(start, end).match(/"created"\s*:\s*"([^"]+)"/);
      if (match) created = match[1];
    }
  }
  const securityPlaceholder = /"dist-tags"\s*:\s*\{[^}]*"latest"\s*:\s*"0\.0\.1-security"/.test(text);
  return { created, securityPlaceholder };
}

async function fetchDownloads(name, { fetchImpl, timeoutMs }) {
  try {
    const res = await fetchImpl(downloadsUrl(name), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.downloads === "number" ? data.downloads : null;
  } catch {
    return null;
  }
}

export async function lookupRegistry(name, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  const now = options.now ?? Date.now;
  if (typeof fetchImpl !== "function") return blank({ error: "fetch is not available" });

  try {
    const [meta, downloads] = await Promise.all([
      fetchMeta(name, { fetchImpl, timeoutMs, maxBytes }),
      fetchDownloads(name, { fetchImpl, timeoutMs }),
    ]);
    if (meta.exists && meta.created) {
      const parsed = Date.parse(meta.created);
      meta.ageDays = Number.isNaN(parsed) ? null : Math.floor((now() - parsed) / DAY_MS);
    }
    if (meta.exists) meta.downloads = downloads;
    return meta;
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return blank({ error: timedOut ? "timed out" : error?.message || "registry lookup failed" });
  }
}

export function applyRegistry(result, registry, { flagUnpublished = false } = {}) {
  const next = { ...result, matches: [...result.matches], registry };
  if (!registry) return next;

  if (registry.securityHold || registry.securityPlaceholder) {
    next.verdict = "critical";
    next.matches.push({
      kind: registry.securityHold ? "security-hold" : "security-placeholder",
      popular: null,
      distance: null,
    });
    return next;
  }

  if (result.verdict === "invalid") return next;

  const lookalike = result.verdict === "medium" || result.verdict === "high" || result.verdict === "critical";
  if (registry.exists && lookalike && registry.ageDays != null && registry.ageDays >= 0 && registry.ageDays < 30) {
    next.verdict = "critical";
    next.matches.push({
      kind: "newly-published",
      popular: result.matches[0]?.popular ?? null,
      distance: null,
      ageDays: registry.ageDays,
    });
  }

  if (registry.exists === false && flagUnpublished && result.verdict !== "builtin") {
    if (result.verdict === "ok") next.verdict = "medium";
    if (result.verdict !== "known") {
      next.matches.push({ kind: "unpublished", popular: null, distance: null });
    }
  }

  return next;
}
