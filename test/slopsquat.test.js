import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { extractPackageRefs, packageFromToken, specifierToPackage } from "../src/extract.js";
import { inspectName } from "../src/inspect.js";
import { canonicalize } from "../src/normalize.js";
import { POPULAR_PACKAGES } from "../src/popular.js";
import { applyRegistry, downloadsUrl, lookupRegistry, registryUrl } from "../src/registry.js";
import { scanProject } from "../src/scan.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const NAME_RE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
}

test("curated names are unique and lowercase", () => {
  assert.equal(new Set(POPULAR_PACKAGES).size, POPULAR_PACKAGES.length);
  for (const name of POPULAR_PACKAGES) {
    assert.equal(canonicalize(name), name, name);
    assert.match(name, NAME_RE, name);
  }
});

test("flags lookalikes and leaves real names alone", () => {
  const lodahs = inspectName("lodahs");
  assert.equal(lodahs.verdict, "high");
  assert.equal(lodahs.matches[0].popular, "lodash");
  assert.equal(lodahs.matches[0].distance, 1);

  const legacy = inspectName("lo-dash");
  assert.equal(legacy.verdict, "high");
  assert.equal(legacy.matches[0].kind, "separator");
  assert.equal(legacy.matches[0].popular, "lodash");
  assert.equal(inspectName("1odash").verdict, "critical");
  assert.equal(inspectName("1odash").matches[0].kind, "confusable");
  assert.equal(inspectName("l\u043edash").verdict, "critical");
  assert.equal(inspectName("l0dahs").verdict, "critical");

  const nextjs = inspectName("nextjs");
  assert.equal(nextjs.verdict, "high");
  assert.equal(nextjs.matches[0].kind, "affix");
  assert.equal(nextjs.matches[0].popular, "next");

  const expressJs = inspectName("express-js");
  assert.equal(expressJs.verdict, "high");
  assert.equal(expressJs.matches[0].popular, "express");
  assert.equal(inspectName("expresss").matches[0].popular, "express");

  assert.equal(inspectName("react").verdict, "known");
  assert.equal(inspectName("preact").verdict, "known");
  assert.equal(inspectName("webpack-cli").verdict, "known");
  assert.equal(inspectName("node-fetch").verdict, "known");
  assert.equal(inspectName("chart.js").verdict, "known");
  assert.equal(inspectName("@types/react").verdict, "known");
  assert.equal(inspectName("@tailwindcss/postcss").verdict, "ok");
  assert.equal(inspectName("eslint-config-next").verdict, "ok");

  const scoped = inspectName("@acme/lodash");
  assert.equal(scoped.verdict, "medium");
  assert.equal(scoped.matches[0].kind, "scope");

  const separator = inspectName("clients3");
  assert.equal(separator.verdict, "high");
  assert.equal(separator.matches[0].kind, "separator");
  assert.equal(separator.matches[0].popular, "@aws-sdk/client-s3");

  assert.equal(inspectName("fs").verdict, "builtin");
  assert.equal(inspectName("node:path").verdict, "builtin");
  assert.equal(inspectName("not a package").verdict, "invalid");
  assert.equal(inspectName("").verdict, "invalid");
});

test("parses install commands and import specifiers", () => {
  assert.equal(packageFromToken("lodash@^4.17.21"), "lodash");
  assert.equal(packageFromToken("@scope/pkg@1.2.3"), "@scope/pkg");
  assert.equal(packageFromToken("npm:lodahs@1.0.0"), "lodahs");
  assert.equal(packageFromToken("./local"), null);
  assert.equal(specifierToPackage("@scope/pkg/sub"), "@scope/pkg");
  assert.equal(specifierToPackage("lodash/get"), "lodash");
  assert.equal(specifierToPackage("./local.js"), null);
  assert.equal(specifierToPackage("node:fs"), null);

  const text = [
    'import lodash from "lodash";',
    "const pkg = require(\"@scope/pkg/sub\");",
    'import "side-effect-pkg";',
    'export { a } from "exported-pkg";',
    "await import(\"dynamic-pkg\");",
    "npm install --save-dev express-js axios@1",
    "npx -y react-codeshift --foo",
    "npx --package lodash -c echo",
    "npm run dev",
  ].join("\n");
  const names = extractPackageRefs(text).map((ref) => ref.name);
  assert.deepEqual(names.sort(), ["@scope/pkg", "axios", "dynamic-pkg", "exported-pkg", "express-js", "lodash", "lodash", "react-codeshift", "side-effect-pkg"]);
  assert.equal(names.includes("echo"), false);
  assert.equal(names.includes("dev"), false);
});

test("registry age and missing names change the verdict", async () => {
  const now = () => Date.parse("2026-12-15T00:00:00.000Z");
  const fetchImpl = async (url) => {
    if (url.includes("api.npmjs.org")) return { ok: true, status: 200, json: async () => ({ downloads: 12 }) };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ versions: { "1.0.0": { description: "x" } }, time: { created: "2026-12-10T00:00:00.000Z" } }),
    };
  };
  const registry = await lookupRegistry("lodahs", { fetchImpl, now });
  const result = applyRegistry(inspectName("lodahs"), registry, { flagUnpublished: true });
  assert.equal(registry.ageDays, 5);
  assert.equal(registry.downloads, 12);
  assert.equal(result.verdict, "critical");

  const old = applyRegistry(inspectName("lodahs"), { ...registry, ageDays: 40 }, { flagUnpublished: true });
  assert.equal(old.verdict, "high");

  const missing = applyRegistry(
    inspectName("totally-unique-pkg-zz"),
    { checked: true, exists: false, created: null, ageDays: null, downloads: null, securityHold: false, error: null },
    { flagUnpublished: true },
  );
  assert.equal(missing.verdict, "medium");
  assert.equal(missing.matches[0].kind, "unpublished");

  const held = applyRegistry(inspectName("react"), {
    checked: true,
    exists: true,
    created: null,
    ageDays: null,
    downloads: null,
    securityHold: true,
    error: null,
  });
  assert.equal(held.verdict, "critical");

  const placeholderBody = JSON.stringify({
    time: { "1.0.0": "2019-11-21T18:08:28.938Z", created: "2019-11-25T16:49:21.220Z" },
    "dist-tags": { latest: "0.0.1-security" },
  });
  const placeholder = await lookupRegistry("lodahs", {
    fetchImpl: async (url) => {
      if (url.includes("api.npmjs.org")) return { ok: true, status: 200, json: async () => ({ downloads: 100 }) };
      return { ok: true, status: 200, text: async () => placeholderBody };
    },
    now,
  });
  const replaced = applyRegistry(inspectName("lodahs"), placeholder, { flagUnpublished: true });
  assert.equal(placeholder.created, "2019-11-25T16:49:21.220Z");
  assert.equal(placeholder.securityPlaceholder, true);
  assert.equal(replaced.verdict, "critical");
  assert.equal(replaced.matches.at(-1).kind, "security-placeholder");

  const failed = await lookupRegistry("react", {
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });
  const unchanged = applyRegistry(inspectName("totally-unique-pkg-zz"), failed, { flagUnpublished: true });
  assert.equal(unchanged.verdict, "ok");
  assert.match(unchanged.registry.error, /offline/);
});

test("registry urls encode scoped names", () => {
  assert.equal(registryUrl("@acme/lodash"), "https://registry.npmjs.org/@acme%2flodash");
  assert.equal(downloadsUrl("@acme/lodash"), "https://api.npmjs.org/downloads/point/last-week/%40acme%2Flodash");
});

test("scan reviews project names and skips node_modules", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "slopsquat-"));
  try {
    const manifest = `{
  "dependencies": {
    "react": "18.0.0",
    "lodash": "4.17.21",
    "lodash-es": "4.17.21",
    "next": "14.0.0",
    "webpack-cli": "5.0.0",
    "node-fetch": "3.0.0",
    "tailwindcss": "3.4.0",
    "postcss": "8.4.0",
    "eslint-config-next": "14.0.0",
    "@types/react": "18.0.0",
    "@tanstack/react-query": "5.0.0",
    "@tailwindcss/postcss": "4.0.0",
    "@acme/lodash": "1.0.0",
    "lodahs": "1.0.0",
    "alias-lodash": "npm:lodahs@1.0.0"
  }
}
`;
    await writeFile(path.join(dir, "package.json"), manifest);
    await mkdir(path.join(dir, "src"));
    await mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(dir, "src", "app.js"), 'import "express-js";\nimport "nextjs";\nimport "node:fs";\nimport "./local.js";\n');
    await writeFile(path.join(dir, "README.md"), "npm install 1odash --save\n");
    await writeFile(path.join(dir, "node_modules", "pkg", "index.js"), 'import "expresss";\n');

    const report = await scanProject(dir, { live: false });
    assert.deepEqual(
      report.findings.map((finding) => finding.name).sort(),
      ["1odash", "@acme/lodash", "express-js", "lodahs", "nextjs"],
    );
    const lodahs = report.findings.find((finding) => finding.name === "lodahs");
    const lodahsLine = manifest.split("\n").findIndex((line) => line.includes('"lodahs"')) + 1;
    const dependency = lodahs.locations.find((location) => location.source === "dependency");
    assert.equal(dependency.line, lodahsLine);
    assert.equal(dependency.source, "dependency");
    assert.ok(lodahs.locations.some((location) => location.source === "alias"));
    assert.equal(report.findings.some((finding) => finding.name === "expresss"), false);

    const ignored = await scanProject(dir, { live: false, ignore: ["lodahs"] });
    assert.equal(ignored.findings.some((finding) => finding.name === "lodahs"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("cli offline json and scan exit codes", async () => {
  const checked = run(["lodahs", "react", "--offline", "--json"]);
  assert.equal(checked.status, 1);
  const body = JSON.parse(checked.stdout);
  assert.equal(body.results[0].name, "lodahs");
  assert.equal(body.results[0].verdict, "high");
  assert.equal(body.results[1].verdict, "known");

  assert.equal(run(["--help"]).status, 0);
  assert.match(run(["--version"]).stdout, /1\.0\.0/);
  assert.equal(run([]).status, 2);
  assert.equal(run(["--nope"]).status, 2);

  const dir = await mkdtemp(path.join(tmpdir(), "slopsquat-cli-"));
  try {
    await writeFile(path.join(dir, "package.json"), '{"dependencies":{"expresss":"1.0.0"}}\n');
    const scanned = run(["scan", dir, "--offline"]);
    assert.equal(scanned.status, 1);
    assert.match(scanned.stdout, /expresss/);
    assert.match(scanned.stdout, /express/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
