import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This public repository must contain no Korean text (Hangul) in tracked files.
// There is no allowlist: any Hangul fails.
//
// Usage: node scripts/check-no-hangul.mjs [--ref <git-rev>] [--cwd <dir>]
// Default checks the Git index (what is staged or checked out, so it is correct
// for pre-commit and for CI); --ref checks a commit tree (for example HEAD).

// Every Unicode block that contains Hangul letters or marks.
export const HANGUL_RANGES = [
  [0x1100, 0x11ff], // Hangul Jamo
  [0x302e, 0x302f], // Hangul tone marks
  [0x3130, 0x318f], // Hangul Compatibility Jamo
  [0x3200, 0x321e], // Enclosed CJK Letters: parenthesized Hangul
  [0x3260, 0x327f], // Enclosed CJK Letters: circled Hangul
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7af], // Hangul Syllables
  [0xd7b0, 0xd7ff], // Hangul Jamo Extended-B
  [0xffa0, 0xffdc], // Halfwidth Hangul Jamo
];

export function hasHangul(text) {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (HANGUL_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi)) return true;
  }
  return false;
}

function swapBytes(buf) {
  const out = Buffer.from(buf.subarray(0, buf.length - (buf.length % 2)));
  out.swap16();
  return out;
}

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

function tryUtf8(buf) {
  try {
    return strictUtf8.decode(buf);
  } catch {
    return null;
  }
}

// Decides from content (never from the file name) whether a blob is text, and
// returns it decoded, or null for a real binary:
//   1. a UTF-8 / UTF-16 BOM decides the encoding;
//   2. otherwise NUL-free, strictly valid UTF-8 is text;
//   3. otherwise a BOM-less UTF-16 file is recognised by NUL bytes sitting on
//      mostly one byte parity (ASCII mixed into UTF-16) and decoding without
//      lone surrogates or control characters;
//   4. everything else is binary and is skipped.
// BOM-less UTF-16 made only of non-ASCII characters has no such pattern and is
// not detected; add a BOM or keep such text out of the repository.
export function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return swapBytes(buf.subarray(2)).toString('utf16le');
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return tryUtf8(buf.subarray(3));
  if (!buf.includes(0)) return tryUtf8(buf);
  let even = 0;
  let odd = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] !== 0) continue;
    if (i % 2 === 0) even += 1;
    else odd += 1;
  }
  const pairs = Math.floor(buf.length / 2);
  if (pairs === 0) return null;
  let decoded = null;
  if (odd / pairs >= 0.25 && even * 4 <= odd) decoded = buf.toString('utf16le');
  else if (even / pairs >= 0.25 && odd * 4 <= even) decoded = swapBytes(buf).toString('utf16le');
  if (decoded === null) return null;
  if (!isPlainText(decoded)) return null;
  return decoded;
}

// False when the text has control characters (other than tab, LF, VT, FF, CR)
// or lone surrogates, which means the bytes were not really UTF-16 text.
function isPlainText(text) {
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x20 && ![0x09, 0x0a, 0x0b, 0x0c, 0x0d].includes(c)) return false;
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = text.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) return false;
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function git(cwd, args, input) {
  const r = spawnSync('git', args, { cwd, input, maxBuffer: 1 << 30 });
  if (r.error || r.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${r.error?.message ?? r.stderr?.toString() ?? r.status}`);
  }
  return r.stdout;
}

// Each -z record is "<meta>\t<path>" terminated by NUL. Only the first tab
// separates meta from path, so paths may contain tabs or newlines.
function parseRecords(output) {
  return output
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf('\t');
      if (tab < 0) throw new Error(`unexpected git output: ${JSON.stringify(record)}`);
      return { meta: record.slice(0, tab).split(' '), file: record.slice(tab + 1) };
    });
}

// Reads every tracked blob from the index (default) or from a commit tree.
export function readTrackedFiles(cwd, ref) {
  const entries = ref
    ? parseRecords(git(cwd, ['ls-tree', '-r', '-z', ref])).map(({ meta: [mode, type, sha], file }) => ({ mode, type, sha, file }))
    : parseRecords(git(cwd, ['ls-files', '-s', '-z'])).map(({ meta: [mode, sha], file }) => ({
        mode,
        type: mode === '160000' ? 'commit' : 'blob',
        sha,
        file,
      }));
  const blobs = entries.filter((e) => e.type === 'blob');
  const out = git(cwd, ['cat-file', '--batch'], blobs.map((b) => b.sha).join('\n') + '\n');
  const files = [];
  let pos = 0;
  for (const b of blobs) {
    const nl = out.indexOf(0x0a, pos);
    const header = out.subarray(pos, nl).toString('utf8');
    const m = /^([0-9a-f]+) (\w+) (\d+)$/u.exec(header);
    if (!m) throw new Error(`cannot read tracked file ${b.file} (${header})`);
    const size = Number(m[3]);
    files.push({ file: b.file, buf: out.subarray(nl + 1, nl + 1 + size) });
    pos = nl + 1 + size + 1;
  }
  return files;
}

export function checkNoHangul({ cwd, ref } = {}) {
  const files = readTrackedFiles(cwd, ref);
  const violations = [];
  for (const { file, buf } of files) {
    const text = decodeText(buf);
    if (text === null) continue; // real binary
    text.split('\n').forEach((rawLine, i) => {
      const line = rawLine.replace(/\r$/u, '');
      if (hasHangul(line)) violations.push({ file, line: i + 1, text: line.trim().slice(0, 100) });
    });
  }
  return { violations, checked: files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let cwd = defaultRoot;
  let ref;
  const argv = process.argv.slice(2);
  let result;
  try {
    for (let i = 0; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === '--ref' || arg === '--cwd') {
        const value = argv[i + 1];
        if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
        if (arg === '--ref') ref = value;
        else cwd = path.resolve(value);
        i += 1;
      } else {
        throw new Error(`unknown argument: ${arg}`);
      }
    }
    result = checkNoHangul({ cwd, ref });
  } catch (error) {
    console.error(`Hangul check could not run: ${error.message}`);
    process.exit(2);
  }
  if (result.violations.length > 0) {
    console.error('Korean text (Hangul) is not allowed in this public repository. Translate it to English.');
    for (const v of result.violations) console.error(`${v.file}:${v.line}: ${v.text}`);
    process.exit(1);
  }
  console.log(`No Hangul found in ${result.checked} tracked files.`);
}
