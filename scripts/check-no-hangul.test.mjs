import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkNoHangul, hasHangul } from './check-no-hangul.mjs';

// Hangul is built from code points so this tracked file stays Hangul-free.
const SYLLABLE = String.fromCodePoint(0xac00);
const HALFWIDTH = String.fromCodePoint(0xffa1);
const JAMO_EXT_A = String.fromCodePoint(0xa960);
const JAMO_EXT_B = String.fromCodePoint(0xd7b0);
const SCRIPT = fileURLToPath(new URL('./check-no-hangul.mjs', import.meta.url));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

function repo() {
  const cwd = mkdtempSync(path.join(tmpdir(), 'hangul-'));
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'user.email', 't@example.com');
  git(cwd, 'config', 'user.name', 't');
  put(cwd, 'README.md', 'plain\n');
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

test('fails loudly when a tracked file cannot be read', (t) => {
  const cwd = repo();
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, 'update-index', '--add', '--cacheinfo', `100644,${'1'.repeat(40)},missing.md`);
  assert.throws(() => run(cwd), /cannot read tracked file missing\.md|git cat-file/u);
  const r = (() => {
    try {
      execFileSync('node', [SCRIPT, '--cwd', cwd], { cwd, stdio: 'pipe' });
      return 0;
    } catch (e) {
      return e.status;
    }
  })();
  assert.equal(r, 2);
});

test('CLI exits 1 on Hangul in --cwd and exits 2 on invalid arguments', (t) => {
  const cwd = repo();
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  put(cwd, 'note.md', `${SYLLABLE}\n`);
  git(cwd, 'add', 'note.md');
  const exitStatus = (args) => {
    try {
      execFileSync('node', [SCRIPT, ...args], { cwd, stdio: 'pipe' });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  assert.equal(exitStatus(['--cwd', cwd]), 1);
  assert.equal(exitStatus(['--ref']), 2);
  assert.equal(exitStatus(['--bogus']), 2);
});

test('detects enclosed CJK Hangul and Hangul tone marks', () => {
  for (const cp of [0x3200, 0x321e, 0x3260, 0x327f, 0x302e, 0x302f]) {
    assert.ok(hasHangul(`x${String.fromCodePoint(cp)}y`), `U+${cp.toString(16)}`);
  }
  assert.ok(!hasHangul(`x${String.fromCodePoint(0x321f)}${String.fromCodePoint(0x3280)}y`));
  const cwd = repo();
  put(cwd, 'a.md', `ok\n${String.fromCodePoint(0x3200)}\n${String.fromCodePoint(0x302e)}\n`);
  git(cwd, 'add', '-A');
  assert.deepEqual(run(cwd).violations.map((v) => v.line), [2, 3]);
  rmSync(cwd, { recursive: true });
});

test('decides text vs binary from content, not the file extension', () => {
  const cwd = repo();
  // Hangul text hidden behind a binary-looking extension or none at all is still checked.
  put(cwd, 'notes.png', `${SYLLABLE}\n`);
  put(cwd, 'Makefile', `${SYLLABLE}\n`);
  put(cwd, 'bom.bin', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${SYLLABLE}\n`)]));
  git(cwd, 'add', '-A');
  assert.deepEqual(run(cwd).violations.map((v) => v.file).sort(), ['Makefile', 'bom.bin', 'notes.png']);
  rmSync(cwd, { recursive: true });
});

test('real binaries are skipped even when bytes look like Hangul', () => {
  const cwd = repo();
  const hangulBytes = Buffer.from(`${SYLLABLE}${SYLLABLE}`); // valid UTF-8 Hangul bytes
  // NUL bytes without a UTF-16 parity pattern, and invalid UTF-8, with no telltale extension.
  put(cwd, 'blob.dat', Buffer.concat([Buffer.from([0, 1, 2, 0xff]), hangulBytes, Buffer.from([0, 0, 0])]));
  put(cwd, 'image.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0xfd]), hangulBytes, Buffer.from([0x80])]));
  put(cwd, 'noext', Buffer.concat([Buffer.from([0xc3, 0x28]), hangulBytes]));
  git(cwd, 'add', '-A');
  assert.deepEqual(run(cwd).violations, []);
  rmSync(cwd, { recursive: true });
});

test('paths containing tabs and newlines are all checked and do not collide', () => {
  const cwd = repo();
  put(cwd, 'a\tb.md', `${SYLLABLE}\n`);
  put(cwd, 'a\tb\tc.md', 'clean\n');
  put(cwd, 'line\nbreak.md', `${SYLLABLE}\n`);
  git(cwd, 'add', '-A');
  const r = run(cwd);
  assert.equal(r.checked, 4);
  assert.deepEqual(r.violations.map((v) => v.file).sort(), ['a\tb.md', 'line\nbreak.md']);
  git(cwd, 'commit', '-qm', 'x');
  assert.equal(run(cwd, { ref: 'HEAD' }).violations.length, 2);
  rmSync(cwd, { recursive: true });
});

test('binary files by extension are skipped', () => {
  const cwd = repo();
  put(cwd, 'x.png', Buffer.from([0, 0xac, 0xd7, 0, 0xea, 0xb0, 0x80]));
  git(cwd, 'add', '-A');
  assert.equal(run(cwd).violations.length, 0);
  rmSync(cwd, { recursive: true });
});
