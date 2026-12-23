import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Every manifest that carries the release version. Codex may append local
// `+codex.<build>` metadata, which is stripped before comparing.
export const versionSources = [
  ['package.json', (m) => m.version],
  ['server.json', (m) => m.version],
  ['gemini-extension.json', (m) => m.version],
  ['.claude-plugin/marketplace.json', (m) => m.plugins?.[0]?.version],
  ['plugins/memostem/.claude-plugin/plugin.json', (m) => m.version],
  ['plugins/hosts/codex/.codex-plugin/plugin.json', (m) => m.version?.replace(/\+codex\.[a-z0-9-]+$/u, '')],
  ['plugins/hosts/cursor/.cursor-plugin/plugin.json', (m) => m.version],
  ['plugins/hosts/antigravity/.antigravity-plugin/plugin.json', (m) => m.version],
];

// The npm CLI (cli/package.json) follows the release version but may ship
// patch releases of its own: it must keep the release's major.minor, and its
// patch may only be at or above the release patch.
export const CLI_PACKAGE = 'cli/package.json';

function parseVersion(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.exec(version ?? '');
  return match && match.slice(1).map(Number);
}

export function cliVersionFollowsRelease(cliVersion, releaseVersion) {
  const cli = parseVersion(cliVersion);
  const release = parseVersion(releaseVersion);
  return Boolean(cli && release && cli[0] === release[0] && cli[1] === release[1] && cli[2] >= release[2]);
}

// The CLI version after setting a release: the release itself, unless the CLI
// already shipped a later patch of the same major.minor.
export function nextCliVersion(currentCli, releaseVersion) {
  return cliVersionFollowsRelease(currentCli, releaseVersion) ? currentCli : releaseVersion;
}

export async function readCliVersion(root) {
  return JSON.parse(await readFile(path.join(root, CLI_PACKAGE), 'utf8')).version;
}

// Returns [{ file, version }] for every manifest. docs/demos is intentionally
// excluded: recordings document the version they were made with.
export async function readManifestVersions(root) {
  return Promise.all(versionSources.map(async ([file, pick]) => ({
    file,
    version: pick(JSON.parse(await readFile(path.join(root, file), 'utf8'))),
  })));
}

export function findVersionMismatches(versions, expected) {
  return versions.filter(({ version }) => version !== expected);
}
