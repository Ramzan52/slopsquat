# slopsquat

Flag npm package names that look like popular packages before you install them.

Coding agents still invent dependency names, and attackers register the predictable ones. This is [slopsquatting](https://arxiv.org/abs/2406.10279). `slopsquat` is a local check for that moment: a name in a manifest, an import, or an install command that is one edit, a confusable character, or a common suffix away from a package people already trust.

It also reports names that are not on the npm registry when you ask it to look. A missing name is a common shape of a hallucinated install. A published name can still be the wrong package.

## Install

```bash
npx slopsquat lodahs
```

Or install it:

```bash
npm install -g slopsquat
```

Node.js 18 or newer. No dependencies.

## Check a name

```bash
slopsquat lodahs nextjs react
slopsquat lodahs --offline
slopsquat lodahs --json
```

A name check queries `registry.npmjs.org` and `api.npmjs.org` so it can show whether the name is published, when it was first published, and last week's downloads. `--offline` skips that and only does the lookalike check.

```text
$ slopsquat lodahs nextjs 1odash react fs --offline
HIGH     lodahs
  1 edit from lodash.

HIGH     nextjs
  Adds a common suffix to next.

CRITICAL 1odash
  Uses characters that look like lodash.

OK       react
  Widely used package name.

BUILTIN  fs
  Node.js built-in module.
```

A live check of `lodahs` also reports that npm replaced that package with the `0.0.1-security` placeholder. The name is still one edit from `lodash`.

## Scan a project

```bash
slopsquat scan .
slopsquat scan . --live
slopsquat scan . --ignore my-internal-pkg
```

`scan` reads `package.json`, imports, `require`, and install commands in source and docs. It skips `node_modules`, lockfiles, `.git`, build folders, and files over 512 KB. The default scan does not use the network. `--live` sends each extracted name to the registry and also flags names that are not published.

## How to read a result

| Verdict | Meaning |
| --- | --- |
| `CRITICAL` | Confusable characters, npm's security placeholder, an HTTP 451 hold, or a lookalike first published in the last 30 days |
| `HIGH` | One edit, a separator-only variant, or a suffix such as `-js` or `-utils` |
| `MEDIUM` | An unknown scope on a popular name, or a name that is not on the registry |
| `OK` | A curated popular name, or no close match |
| `BUILTIN` | A Node.js built-in module |

Exit code `1` means at least one name needs a human to look at it. Exit code `0` does not mean the package is safe to install.

## Library

```js
import { inspectName, scanProject } from "slopsquat";

inspectName("lodahs");
// { name: "lodahs", verdict: "high", matches: [{ kind: "edit-distance", popular: "lodash", distance: 1 }], ... }

await scanProject(".", { live: false });
```

## Limits

This compares names with a curated snapshot of widely used packages from December 2026. It is a heuristic.

- A curated hit means the name matches that list. It does not mean the latest version is safe.
- No close match means the name is not a lookalike of that list. It can still be malicious, new, or invented.
- Fuzzy matching starts at 5 characters and allows one edit, or two edits for names of 12 or more. Short names are exact-matched only.
- Scoped typos are compared on the unscoped part. Official scopes such as `@types` and `@babel` are not treated as scope squats.
- `scan --live` and single-name checks send package names to the public npm registry. `--offline` and a default `scan` do not.

## License

MIT
