import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSkillDrift } from './lib/skill-copies.mjs';
import { CLI_PACKAGE, nextCliVersion, versionSources } from './lib/versions.mjs';

// Usage: npm run version:set -- 0.7.0
// Writes one release version into every manifest and moves the CLI up to it;
// `npm run check` verifies the result.
// A release must not ship drifted host skills, so the copies are checked first.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];
assert.match(version ?? '', /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u, 'usage: npm run version:set -- <major.minor.patch>');
const drift = await findSkillDrift(root);
assert.deepEqual(drift, [], 'host skills copies drift from plugins/memostem/skills; run npm run skills:sync first');

const targets = [
  ['package.json', (m) => { m.version = version; }],
  ['server.json', (m) => { m.version = version; }],
  ['gemini-extension.json', (m) => { m.version = version; }],
  ['plugins/memostem/.claude-plugin/plugin.json', (m) => { m.version = version; }],
  ['plugins/hosts/codex/.codex-plugin/plugin.json', (m) => { m.version = version; }],
  ['plugins/hosts/cursor/.cursor-plugin/plugin.json', (m) => { m.version = version; }],
  ['plugins/hosts/antigravity/.antigravity-plugin/plugin.json', (m) => { m.version = version; }],
  ['.claude-plugin/marketplace.json', (m) => { m.plugins[0].version = version; }],
];
// Every manifest the version checker reads must also be written here.
assert.deepEqual(
  targets.map(([file]) => file).sort(),
  versionSources.map(([file]) => file).sort(),
  'set-version targets must match the version sources in scripts/lib/versions.mjs',
);
for (const [file, update] of targets) {
  const filePath = path.join(root, file);
  const manifest = JSON.parse(await readFile(filePath, 'utf8'));
  update(manifest);
  await writeFile(filePath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${file} -> ${version}`);
}

// The CLI keeps a later patch it already shipped for this major.minor.
const cliPath = path.join(root, CLI_PACKAGE);
const cliManifest = JSON.parse(await readFile(cliPath, 'utf8'));
cliManifest.version = nextCliVersion(cliManifest.version, version);
await writeFile(cliPath, `${JSON.stringify(cliManifest, null, 2)}\n`);
console.log(`${CLI_PACKAGE} -> ${cliManifest.version}`);
