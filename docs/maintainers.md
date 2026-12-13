# Maintainer guide

Operational steps for this repository. User-facing install and privacy
information lives in the [README](../README.md).

## OpenAI plugin portal ZIP

The OpenAI plugin portal package is a ZIP built by
`npm run package:portal` (the `memostem` skill, `assets/logo-mark.png` from
the repository root, and a generated
root `plugin.json`; no hooks and no `.app.json`). The MCP server is connected
separately in the portal (**With MCP**, **Universal**, URL
`https://mcp.memostem.com/mcp`). A new version of an existing listing must keep
its MCP declaration: pass `--name=<portal package name>` and `--with-mcp-json`
to add the generated root `mcp.json`.

## Validate locally

```bash
npm run check
python3 /path/to/plugin-creator/scripts/validate_plugin.py plugins/memostem
claude plugin validate .
claude plugin validate plugins/memostem
```

`npm run check` is dependency-free and deterministic (no network). It validates
both marketplaces, cross-platform metadata, one release version across every
manifest, the Gemini extension and its `GEMINI.md`, the skill tree, MCP Registry
metadata, the public/private boundary, symlinks, common secret patterns, and the
versioned [`contracts/mcp-compatibility.json`](../contracts/mcp-compatibility.json)
contract.

## Scheduled health checks

`.github/workflows/public-health.yml` runs weekly and on demand. It checks the
public links (privacy, terms, support, plugins pages and directory links) with a
pinned link checker, and runs `npm run check:mcp-discovery` against
`https://mcp.memostem.com/mcp`, failing on tool-name drift from the contract.
These need the network, so they are not part of pull request CI.

## Publishing and releases

- Bump the release version everywhere with `npm run version:set -- <x.y.z>`.
  `npm run check` fails if any manifest disagrees (`server.json`, `package.json`,
  `gemini-extension.json`, the Claude marketplace and plugin manifests, and the
  Codex and Cursor plugin manifests). `docs/demos` is excluded.
- Remote server metadata is published from `server.json` to the official MCP
  Registry when a GitHub Release is published. The workflow refuses a release
  whose tag is not `v<version>` for **every** manifest. Manual runs are limited
  to `main`.
- `gemini-extension.json` is a remote-MCP Gemini CLI extension manifest. It
  loads `GEMINI.md` as context (no skill, no credentials). It is not listed
  until the repository carries the `gemini-cli-extension` topic.
- Provider review and approval are external states: a public repository or a
  successful registry workflow does not prove a directory listing is live.
- GitHub Actions are pinned to full commit SHAs with a version comment. Update
  the SHA and the comment together.

## Images and the Claude plugin folder

The Claude directory blocks images or fonts it cannot check, with one
exception: the listing icon at `.claude-plugin/icon.png` inside the plugin
folder (a square PNG, 512-2048px). `plugins/memostem` (the folder every native
marketplace installs) therefore ships only that icon; `npm run check` fails
if any other image is added. The logo lives at the repository root in
`assets/`: the Cursor manifest reads it by absolute URL, the OpenAI portal ZIP
copies it in at build time, and the directory icon is a copy of it.
