import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkNoHangul, hasHangul, lineHash } from './check-no-hangul.mjs';

// Hangul is built from code points so this tracked file stays Hangul-free.
const SYLLABLE = String.fromCodePoint(0xac00);
const HALFWIDTH = String.fromCodePoint(0xffa1);
const JAMO_EXT_A = String.fromCodePoint(0xa960);
const JAMO_EXT_B = String.fromCodePoint(0xd7b0);
const SCRIPT = fileURLToPath(new URL('./check-no-hangul.mjs', import.meta.url));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

function repo(allow = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'hangul-'));
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'user.email', 't@example.com');
  git(cwd, 'config', 'user.name', 't');
  put(cwd, 'scripts/hangul-allowlist.json', JSON.stringify({ files: allow }));
  git(cwd, 'add', '-A');
  return cwd;
}

function put(cwd, file, content) {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), content);
}

const run = (cwd, opts = {}) => checkNoHangul({ cwd, ...opts });

test('detects every Hangul block', () => {
  for (const ch of [SYLLABLE, HALFWIDTH, JAMO_EXT_A, JAMO_EXT_B, String.fromCodePoint(0x1100), String.fromCodePoint(0x3131)]) {
    assert.ok(hasHangul(`x ${ch} y`), `U+${ch.codePointAt(0).toString(16)}`);
  }
  assert.ok(!hasHangul('plain ASCII and kana: あ'));
});

test('flags halfwidth and extended Jamo in a tracked file', () => {
  const cwd = repo();
  put(cwd, 'a.md', `one\n${HALFWIDTH}\n${JAMO_EXT_A}\n${JAMO_EXT_B}\n`);
  git(cwd, 'add', '-A');
  const { violations } = run(cwd);
  assert.deepEqual(violations.map((v) => v.line), [2, 3, 4]);
  rmSync(cwd, { recursive: true });
});

test('detects Hangul in UTF-16 files with and without BOM', () => {
  const cwd = repo();
  const text = `hello ${SYLLABLE}\n`;
  put(cwd, 'le-bom.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
  put(cwd, 'be-bom.txt', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]));
  put(cwd, 'le-nobom.txt', Buffer.from(text, 'utf16le'));
  put(cwd, 'be-nobom.txt', Buffer.from(text, 'utf16le').swap16());
  git(cwd, 'add', '-A');
  const files = new Set(run(cwd).violations.map((v) => v.file));
  assert.deepEqual([...files].sort(), ['be-bom.txt', 'be-nobom.txt', 'le-bom.txt', 'le-nobom.txt']);
  rmSync(cwd, { recursive: true });
});

test('checks staged content even when the working tree is clean', () => {
  const cwd = repo();
  put(cwd, 'a.md', `${SYLLABLE}\n`);
  git(cwd, 'add', 'a.md');
  put(cwd, 'a.md', 'clean\n'); // unstaged edit hides it from the working tree
  assert.equal(run(cwd).violations.length, 1);
  git(cwd, 'commit', '-qm', 'x');
  assert.equal(run(cwd, { ref: 'HEAD' }).violations.length, 1);
  rmSync(cwd, { recursive: true });
});

test('fails loudly when a tracked file cannot be read', () => {
  const cwd = repo();
  git(cwd, 'update-index', '--add', '--cacheinfo', `100644,${'1'.repeat(40)},missing.md`);
  assert.throws(() => run(cwd), /cannot read tracked file missing\.md|git cat-file/u);
  const r = (() => {
    try {
      execFileSync('node', [SCRIPT], { cwd, stdio: 'pipe' });
    } catch (e) {
      return e.status;
    }
  })();
  assert.notEqual(r, 0);
  rmSync(cwd, { recursive: true });
});

test('allowlist pins exact lines: approved line passes, new Hangul in the same file fails', () => {
  const approved = `approved ${SYLLABLE}`;
  const cwd = repo({ 'doc.md': [{ line: 1, sha256: lineHash(approved) }] });
  put(cwd, 'doc.md', `${approved}\nplain\n`);
  git(cwd, 'add', '-A');
  assert.deepEqual(run(cwd), { violations: [], stale: [], checked: 2 });
  put(cwd, 'doc.md', `${approved}\nplain\nnew ${SYLLABLE}${SYLLABLE}\n${approved} extra\n`);
  git(cwd, 'add', '-A');
  assert.deepEqual(run(cwd).violations.map((v) => v.line), [3, 4]);
  // CRLF endings do not change the pinned hash
  put(cwd, 'doc.md', `${approved}\r\n`);
  git(cwd, 'add', '-A');
  assert.equal(run(cwd).violations.length, 0);
  rmSync(cwd, { recursive: true });
});

test('allowlist entries whose line disappeared are reported as stale', () => {
  const cwd = repo({ 'doc.md': [{ line: 1, sha256: lineHash(`gone ${SYLLABLE}`) }] });
  put(cwd, 'doc.md', 'plain\n');
  git(cwd, 'add', '-A');
  assert.equal(run(cwd).stale.length, 1);
  rmSync(cwd, { recursive: true });
});

test('binary files by extension are skipped', () => {
  const cwd = repo();
  put(cwd, 'x.png', Buffer.from([0, 0xac, 0xd7, 0, 0xea, 0xb0, 0x80]));
  git(cwd, 'add', '-A');
  assert.equal(run(cwd).violations.length, 0);
  rmSync(cwd, { recursive: true });
});
