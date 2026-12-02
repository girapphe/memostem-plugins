import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findVersionMismatches, readManifestVersions } from './lib/versions.mjs';

// Usage: node scripts/check-versions.mjs [expected-version]
// Without an argument, every manifest must match package.json.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versions = await readManifestVersions(root);
const expected = process.argv[2] ?? versions.find(({ file }) => file === 'package.json').version;
assert.match(expected, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u, `invalid version ${expected}`);
const mismatches = findVersionMismatches(versions, expected);
assert.deepEqual(mismatches, [], `manifest versions must all equal ${expected}`);
console.log(`All ${versions.length} manifests are at ${expected}.`);
