# Maintainer guide

Operational steps for this repository. User-facing install and privacy
information lives in the [README](../README.md).

## OpenAI plugin portal ZIP

The OpenAI plugin portal package is a ZIP built by
`npm run package:portal` (the `memostem` skill, `assets/logo-mark.png` from
the repository root, and a generated
root `plugin.json`; no hooks and no `.app.json`). The MCP server is connected
separately in the portal (**With MCP**, **Universal**, URL
`https://www.memostem.com/api/mcp`). A new version of an existing listing must
keep its MCP declaration: pass `--name=<portal package name>` and
`--with-mcp-json` to add the generated root `mcp.json`. That file declares the
same `https://www.memostem.com/api/mcp`, the URL already registered for the
listing; the portal rejects another one. The host manifests and other channels
use `https://mcp.memostem.com/mcp`, so do not copy either URL over the other.

## Validate locally

```bash
npm run check
python3 /path/to/plugin-creator/scripts/validate_plugin.py plugins/memostem
claude plugin validate .
claude plugin validate plugins/memostem
agy plugin validate plugins/hosts/antigravity --strict
node cli/bin/memostem.mjs install --dry-run --host all
```

`agy plugin validate plugins/hosts/antigravity --strict` must report 0 errors
and 0 warnings. Validate that folder, not the repository root: the root is the
Gemini CLI extension and is not an Antigravity plugin, so `agy plugin validate .`
reports a missing `plugin.json`. A root Antigravity manifest was tried and
rejected because agy warns that the root `AGENTS.md` and `GEMINI.md` are never
loaded, and both must stay where they are for coding agents and Gemini CLI.

`npm run check` is dependency-free and deterministic (no network). It validates
all three marketplaces, cross-platform metadata, one release version across every
manifest, the Gemini extension and its `GEMINI.md`, the skill tree, MCP Registry
metadata, the Antigravity plugin folder, the `cli/` installer package, the
public/private boundary, symlinks, common secret patterns, and the
versioned [`contracts/mcp-compatibility.json`](../contracts/mcp-compatibility.json)
contract. It also runs the installer's `node --test` suite in `cli/test/`.

## Skills copies

`plugins/memostem/skills` is the only authoring copy. Codex, Cursor,
Antigravity and the `cli/` package each install one directory, so each carries a
byte-identical copy: `plugins/hosts/codex/skills`, `plugins/hosts/cursor/skills`,
`plugins/hosts/antigravity/skills` and `cli/skills`. After editing the skill,
run `npm run skills:sync`. `npm run check`, `scripts/check-versions.mjs` and
`npm run version:set` all fail while a copy drifts.

## Unified installer (`cli/`)

`cli/` is the `memostem` npm package (girapphe/memostem#724). It is the only
publishable package in this repository; the root `package.json` stays
`private`. It must stay dependency-free with no install scripts, and
`npm run check` verifies its endpoint, Codex scopes and version against the
manifests and contract.

The CLI version follows the release version but may run ahead by patch
releases: it must keep the release's major.minor, with a patch equal to or
above the release patch (CLI 1.0.1 with plugins at 1.0.0 is valid; 1.1.0 or
0.9.9 is not). This lets a CLI-only fix ship without bumping the plugin
manifests. `npm run version:set -- <x.y.z>` sets the CLI to the release
version unless the CLI already has a later patch of the same major.minor, so
it never moves the CLI backwards. The CLI installs the plugins from `main`
(marketplace, Codex `--ref main`, Antigravity tree URL), not from a version
or tag, so a CLI patch installs whatever plugin version `main` carries.

The CLI is published on npm as `memostem`, and user docs show `npx memostem`.
To try unreleased changes, run `node cli/bin/memostem.mjs` from a checkout.

### Releasing the CLI to npm

`.github/workflows/publish-cli.yml` publishes on a pushed `cli-v<version>` tag
(for example `cli-v1.0.1`). Plugin releases use `v<version>` tags and GitHub
Releases, so the two never trigger each other. Do not create a GitHub Release
for a `cli-v` tag: the MCP Registry workflow runs on published releases and
rejects tags that are not `v<version>`.

The workflow uses npm Trusted Publishing (GitHub OIDC, no stored npm token) and
publishes with provenance. Before publishing it checks the protected
environment, that the tagged commit is on `main`, that the tag equals
`cli-v` plus `cli/package.json`'s version, runs `npm run check`, compares the
packed tarball with the `files` allowlist, and runs the packed CLI with
`install --dry-run --host all`.

#### First release and publisher setup

A person does this, once. It is complete for `memostem`: 1.0.0 was published
manually and 1.0.1 was the first workflow publish. It is kept for setting up the
package or publisher again. The order matters:

- npm can
  [configure a trusted publisher](https://docs.npmjs.com/cli/v11/commands/npm-trust/#prerequisites)
  only for a package that already exists.
- A name and version
  [can never be published twice](https://docs.npmjs.com/cli/v11/commands/npm-publish/#description),
  so the workflow cannot republish a manually published version. After a manual
  1.0.0, do not push `cli-v1.0.0` to publish it again.
- A new trusted publisher configuration
  [expires](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry)
  unless its first successful publish happens within 2 days.

**Prerequisite: the GitHub environment.** Before adding the trusted publisher,
in **Settings → Environments**, create `npm-publish` with exactly one
**Required reviewer** (a user; leave **Prevent self-review** off), turn off
**Allow administrators to bypass configured protection rules**, and under
**Deployment branches and tags** allow only one rule: ref type **Tag**, pattern
`cli-v[0-9]*.[0-9]*.[0-9]*`. Add the environment variable
`NPM_RELEASE_REVIEWER_ID` with that reviewer's numeric GitHub user id. The
workflow fails if the environment differs from this policy.

1. **Publish 1.0.0 manually.** From `cli/`, run `npm publish --access public`
   with a 2FA account. This version has no OIDC provenance. Skip this step if
   the package already exists on npm.
2. **Prepare a new version.** Raise the version as in step 1 of
   [Every later release](#every-later-release) and merge it to `main`. Do not
   add the trusted publisher yet.
3. **Add the trusted publisher and publish, within 2 days.** Start only when you
   and the required reviewer are ready to release. In the package's npm
   **Settings → Trusted publishing**, add a GitHub Actions publisher:
   organization `girapphe`, repository `memostem-plugins`, workflow
   `publish-cli.yml`, environment `npm-publish`. Under **Allowed actions**,
   select `npm publish`: the workflow publishes directly, and a new
   configuration otherwise allows only `npm stage publish`. Then tag the new
   version and approve the run (steps 2 and 3 of
   [Every later release](#every-later-release)). The approval and a successful
   publish must both fit in the 2 days. If the configuration expires, delete it,
   create a new one, and re-run the failed workflow run.
4. **Confirm provenance.** Check on npmjs.com that the new version shows
   provenance, and run the command in step 4 of
   [Every later release](#every-later-release). Then set **Publishing access**
   to **Require two-factor authentication and disallow bypass 2FA tokens**, so a
   version is published either by the workflow or by a maintainer completing
   2FA, never by a token that bypasses 2FA.
5. **Switch user docs to `npx memostem`.** Do this only after step 4; until
   then, user docs must not point to it.

#### Every later release

1. Merge the version change to `main`: `npm run version:set -- <x.y.z>` for a
   full release, or only `cli/package.json`'s version for a CLI-only patch.
2. Tag the merge commit and push the tag: `git tag cli-v<x.y.z> && git push
   origin cli-v<x.y.z>`.
3. In **Actions**, inspect the run's commit and workflow, then **Review
   deployments → npm-publish → Approve and deploy**.
4. Check the version and its provenance on npmjs.com, then run
   `npx memostem@<x.y.z> install --dry-run --host all`.

## Scheduled health checks

`.github/workflows/public-health.yml` runs weekly and on demand. It checks the
public links (privacy, terms, support, plugins pages and directory links) with a
pinned link checker, and runs `npm run check:mcp-discovery` against
`https://mcp.memostem.com/mcp`, failing on tool-name drift from the contract.
These need the network, so they are not part of pull request CI.

## Publishing and releases

- Bump the release version everywhere with `npm run version:set -- <x.y.z>`.
  `npm run check` fails if any manifest disagrees (`server.json`, `package.json`,
  `gemini-extension.json`, the Claude marketplace and plugin manifests, the
  Codex, Cursor and Antigravity plugin manifests). `cli/package.json` follows
  the rule in [Unified installer](#unified-installer-cli). `docs/demos` is
  excluded.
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
fails if one is added. The Codex, Cursor and Antigravity host packages live
outside it under `plugins/hosts/` with byte-identical skills copies; the
Antigravity package carries its own copy of the logo for the plugin card. The logo lives at
the repository root in `assets/` for the OpenAI portal ZIP.

The directory listing icon is not read from the repository after the first
portal save: it is uploaded and reviewed in the developer portal. Adding
`.claude-plugin/icon.png` now would be refused as a new image (v0.6.7 was
refused for exactly that file) and would not change the listing icon.

The Claude manifest does not declare `privacyPolicyUrl`, and skill text carries
no web addresses. The directory refuses an update that names an address the
live version (0.6.11) lacks: 0.6.15 was refused for `privacyPolicyUrl`, and
0.6.16 to 0.6.19 also for the My Knowledge link in `retrieval-workflows.md`. A
missing `privacyPolicyUrl` is only a warning, and the listing keeps the privacy
URL from the original submission. 0.6.14 had neither address and was refused
with "Needs a person's approval"; that finding needs an appeal, not an edit.
0.6.20 removed both addresses and was refused only with "Names a new web
address", although no web address was left that 0.6.11 lacks.
