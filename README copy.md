# slopsquat

[![npm](https://img.shields.io/npm/v/slopsquat)](https://www.npmjs.com/package/slopsquat)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero dependencies](https://img.shields.io/badge/dependencies-zero-brightgreen)](#)

**Flag npm package names that look like popular packages before you install them.**

`slopsquat` is a Node.js CLI for identifying npm package-name lookalikes, including names that may already exist in the registry.

- npm: https://www.npmjs.com/package/slopsquat
- Source: https://github.com/Ramzan52/slopsquat

## Why

Coding agents can invent plausible package names. Attackers may register predictable names and wait for someone to install them. This attack pattern is known as **slopsquatting**.

A missing package is not the only concern: a suspicious name may already exist and resemble a package developers trust. `slopsquat` checks for lookalike patterns rather than treating registry existence as proof of safety.

## Features

- Checks one or more package names for one-character edits.
- Looks for visually confusable characters, including digit/letter and Cyrillic/Latin lookalikes.
- Checks separator tricks and common suffixes such as `-js`.
- Scans a project's `package.json`, import statements, and install commands.
- Skips `node_modules`.
- Normal scans stay on the local machine.
- Optional `--live` mode asks the public npm registry for publication information, including first publication and previous-week downloads.
- Zero runtime dependencies.

## Requirements

- Node.js 18 or newer.
- npm.

## Usage

```bash
npx slopsquat lodahs
npx slopsquat scan .
npx slopsquat scan . --live
```

## Example

A check performed on **15 December 2026** reported `lodahs` as one edit away from `lodash`.

At the time, npm had replaced `lodahs` with its `0.0.1-security` placeholder. The name still showed approximately 9,200 downloads in the preceding week. That download figure is a dated observation, not a permanent statistic.

Other examples:
- `nextjs` is flagged as a lookalike of `next`.
- `react` is recognized as a widely used package name, not a warning.

## Interpreting results and limitations

A lookalike finding is a reason to pause and verify the package name and its source, not proof that a package is malicious.

- `slopsquat` does not detect all malware.
- A name on its curated list is not proof that the latest version is safe.
- No close match does not mean a package is safe.
- Registry metadata and download counts can change over time.
- Review the package, maintainers, source, release history, and exact version before installing.

## Project details

| Property | Value |
| --- | --- |
| Version | `1.0.0` |
| npm account | `ramzanarifsheikh` |
| Runtime | Node.js 18+ |
| Dependencies | Zero |
| License | MIT |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). For security-sensitive reports, see [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
