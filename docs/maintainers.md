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

The Claude directory blocks images or fonts it cannot check, and Claude Code
does not read a plugin `icon`. `plugins/memostem` (the folder the Claude
marketplace installs) therefore ships no images or fonts; `npm run check`
fails if one is added. The Codex and Cursor host packages live outside it
under `plugins/hosts/` with byte-identical skills copies. The logo lives at
the repository root in `assets/` for the OpenAI portal ZIP.

The directory listing icon is not read from the repository after the first
portal save: it is uploaded and reviewed in the developer portal. Adding
`.claude-plugin/icon.png` now would be refused as a new image (v0.6.7 was
refused for exactly that file) and would not change the listing icon.

The Claude manifest declares `privacyPolicyUrl`, which the directory reads for
the listing. 0.6.14, without it and otherwise identical to the live 0.6.11, was
still refused with "Needs a person's approval", so the field was not the cause.
