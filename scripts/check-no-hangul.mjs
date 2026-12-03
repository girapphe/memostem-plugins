import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This public repository must contain no Korean text (Hangul) in tracked files.
// Narrow, hash-pinned exemptions live in scripts/hangul-allowlist.json.
//
// Usage: node scripts/check-no-hangul.mjs [--ref <git-rev>]
// Default checks the Git index (what is staged or checked out, so it is correct
// for pre-commit and for CI); --ref checks a commit tree (for example HEAD).

const ALLOWLIST_PATH = 'scripts/hangul-allowlist.json';

// Every Unicode block that contains Hangul letters.
export const HANGUL_RANGES = [
  [0x1100, 0x11ff], // Hangul Jamo
  [0x3130, 0x318f], // Hangul Compatibility Jamo
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7af], // Hangul Syllables
  [0xd7b0, 0xd7ff], // Hangul Jamo Extended-B
  [0xffa0, 0xffdc], // Halfwidth Hangul Jamo
];

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.mp4', '.mov', '.webm',
  '.mp3', '.wav', '.pdf', '.zip', '.gz', '.woff', '.woff2', '.ttf', '.otf',
]);

export function hasHangul(text) {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (HANGUL_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi)) return true;
  }
  return false;
}

export const lineHash = (line) => createHash('sha256').update(line, 'utf8').digest('hex');

function swapBytes(buf) {
  const out = Buffer.from(buf.subarray(0, buf.length - (buf.length % 2)));
  out.swap16();
  return out;
}

// Returns the text views to scan for one file. Several views are returned only
// when the encoding is ambiguous (NUL bytes without a BOM).
export function decodeViews(buf, file) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return [buf.subarray(2).toString('utf16le')];
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return [swapBytes(buf.subarray(2)).toString('utf16le')];
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return [buf.subarray(3).toString('utf8')];
  if (BINARY_EXTENSIONS.has(path.extname(file).toLowerCase())) return [];
  const views = [buf.toString('utf8')];
  if (buf.includes(0)) {
    views.push(buf.toString('utf16le'), swapBytes(buf).toString('utf16le'));
  }
  return views;
}

function git(cwd, args, input) {
  const r = spawnSync('git', args, { cwd, input, maxBuffer: 1 << 30 });
  if (r.error || r.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${r.error?.message ?? r.stderr?.toString() ?? r.status}`);
  }
  return r.stdout;
}

// Reads every tracked blob from the index (default) or from a commit tree.
export function readTrackedFiles(cwd, ref) {
  const entries = ref
    ? git(cwd, ['ls-tree', '-r', '-z', ref]).toString('utf8').split('\0').filter(Boolean).map((l) => {
        const [meta, file] = l.split('\t');
        const [mode, type, sha] = meta.split(' ');
        return { mode, type, sha, file };
      })
    : git(cwd, ['ls-files', '-s', '-z']).toString('utf8').split('\0').filter(Boolean).map((l) => {
        const [meta, file] = l.split('\t');
        const [mode, sha] = meta.split(' ');
        return { mode, type: mode === '160000' ? 'commit' : 'blob', sha, file };
      });
  const blobs = entries.filter((e) => e.type === 'blob');
  const out = git(cwd, ['cat-file', '--batch'], blobs.map((b) => b.sha).join('\n') + '\n');
  const files = new Map();
  let pos = 0;
  for (const b of blobs) {
    const nl = out.indexOf(0x0a, pos);
    const header = out.subarray(pos, nl).toString('utf8');
    const m = /^([0-9a-f]+) (\w+) (\d+)$/u.exec(header);
    if (!m) throw new Error(`cannot read tracked file ${b.file} (${header})`);
    const size = Number(m[3]);
    files.set(b.file, out.subarray(nl + 1, nl + 1 + size));
    pos = nl + 1 + size + 1;
  }
  return files;
}

export function checkNoHangul({ cwd, ref } = {}) {
  const files = readTrackedFiles(cwd, ref);
  const raw = files.get(ALLOWLIST_PATH);
  if (!raw) throw new Error(`${ALLOWLIST_PATH} must be tracked`);
  const allow = JSON.parse(raw.toString('utf8')).files ?? {};
  const violations = [];
  const used = new Map();
  for (const [file, buf] of files) {
    const approved = new Set((allow[file] ?? []).map((e) => e.sha256));
    const seen = new Set();
    for (const view of decodeViews(buf, file)) {
      view.split('\n').forEach((rawLine, i) => {
        const line = rawLine.replace(/\r$/u, '');
        if (!hasHangul(line)) return;
        const hash = lineHash(line);
        if (approved.has(hash)) {
          seen.add(hash);
        } else {
          violations.push({ file, line: i + 1, text: line.trim().slice(0, 100), hash });
        }
      });
    }
    used.set(file, seen);
  }
  const stale = [];
  for (const [file, entries] of Object.entries(allow)) {
    const seen = used.get(file);
    for (const e of entries) {
      if (!seen?.has(e.sha256)) stale.push({ file, line: e.line, hash: e.sha256 });
    }
  }
  return { violations, stale, checked: files.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const refIdx = process.argv.indexOf('--ref');
  const ref = refIdx > 0 ? process.argv[refIdx + 1] : undefined;
  let result;
  try {
    result = checkNoHangul({ cwd: root, ref });
  } catch (error) {
    console.error(`Hangul check could not run: ${error.message}`);
    process.exit(2);
  }
  const { violations, stale, checked } = result;
  if (violations.length > 0) {
    console.error(
      `Korean text (Hangul) is not allowed in this public repository. Translate it to English. For functional localization only, get owner approval and add the exact line hash to ${ALLOWLIST_PATH}.`,
    );
    for (const v of violations) console.error(`${v.file}:${v.line}: ${v.text}  [sha256 ${v.hash}]`);
  }
  if (stale.length > 0) {
    console.error(`Stale entries in ${ALLOWLIST_PATH} (approved line no longer present; remove them):`);
    for (const s of stale) console.error(`${s.file} (line ${s.line}) sha256 ${s.hash}`);
  }
  if (violations.length > 0 || stale.length > 0) process.exit(1);
  const n = Object.values(JSON.parse(readTrackedFiles(root, ref).get(ALLOWLIST_PATH)).files).flat().length;
  console.log(`No unapproved Hangul in ${checked} tracked files (${n} approved lines allowlisted).`);
}
