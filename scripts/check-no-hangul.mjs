import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This public repository must contain no Korean text (Hangul) in tracked files,
// except files listed in scripts/hangul-allowlist.json.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Hangul Jamo (0x1100-0x11FF), Compatibility Jamo (0x3130-0x318F), Syllables (0xAC00-0xD7AF).
const RANGES = [[0x1100, 0x11ff], [0x3130, 0x318f], [0xac00, 0xd7af]];
const hasHangul = (line) =>
  [...line].some((ch) => RANGES.some(([lo, hi]) => ch.codePointAt(0) >= lo && ch.codePointAt(0) <= hi));
const { files: allowed } = JSON.parse(readFileSync(path.join(root, 'scripts/hangul-allowlist.json'), 'utf8'));
const allow = new Set(allowed);

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

const violations = [];
for (const file of tracked) {
  if (allow.has(file)) continue;
  let buf;
  try {
    buf = readFileSync(path.join(root, file));
  } catch {
    continue; // deleted or unreadable
  }
  if (buf.includes(0)) continue; // binary
  buf
    .toString('utf8')
    .split('\n')
    .forEach((line, i) => {
      if (hasHangul(line)) violations.push(`${file}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
}

if (violations.length > 0) {
  console.error(
    `Korean text (Hangul) is not allowed in this public repository. Translate it to English, or, for functional localization only, get owner approval and add the file to scripts/hangul-allowlist.json.\n${violations.join('\n')}`,
  );
  process.exit(1);
}
console.log(`No Hangul found in ${tracked.length} tracked files (${allow.size} allowlisted).`);
