import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSkillDrift, skillCopies, skillsSource, syncSkillCopies } from './lib/skill-copies.mjs';

// Usage: npm run skills:sync
// Replaces every host skills copy with the authoring source.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await syncSkillCopies(root);
const drift = await findSkillDrift(root);
if (drift.length > 0) throw new Error(`skills copies still drift:\n${drift.join('\n')}`);
for (const copy of skillCopies) console.log(`${skillsSource} -> ${copy}`);
