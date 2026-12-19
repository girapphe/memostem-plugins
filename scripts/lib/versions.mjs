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
  ['cli/package.json', (m) => m.version],
];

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
