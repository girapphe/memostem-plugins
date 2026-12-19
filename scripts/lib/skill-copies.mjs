import { cp, lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

// plugins/memostem/skills is the only authoring copy. Every other host
// package installs a whole directory and cannot resolve files outside it, so
// each carries a byte-identical copy that `npm run check` compares, and
// `npm run skills:sync` regenerates.
export const skillsSource = 'plugins/memostem/skills';
export const skillCopies = [
  'plugins/hosts/codex/skills',
  'plugins/hosts/cursor/skills',
  'plugins/hosts/antigravity/skills',
  'cli/skills',
];

async function listFiles(directory, base = directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name === '.omc') continue;
    const absolute = path.join(directory, entry.name);
    if ((await lstat(absolute)).isSymbolicLink()) throw new Error(`symlinks are not allowed: ${absolute}`);
    if (entry.isDirectory()) files.push(...await listFiles(absolute, base));
    else if (entry.isFile()) files.push(path.relative(base, absolute).split(path.sep).join('/'));
  }
  return files.sort();
}

// Returns one message per drifted copy (missing, extra, or changed files).
export async function findSkillDrift(root) {
  const sourceRoot = path.join(root, skillsSource);
  const sourceFiles = await listFiles(sourceRoot);
  const problems = [];
  for (const copy of skillCopies) {
    const copyRoot = path.join(root, copy);
    let copyFiles;
    try {
      copyFiles = await listFiles(copyRoot);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      problems.push(`${copy} is missing`);
      continue;
    }
    const missing = sourceFiles.filter((file) => !copyFiles.includes(file));
    const extra = copyFiles.filter((file) => !sourceFiles.includes(file));
    if (missing.length > 0) problems.push(`${copy} is missing ${missing.join(', ')}`);
    if (extra.length > 0) problems.push(`${copy} has extra ${extra.join(', ')}`);
    for (const file of sourceFiles.filter((name) => copyFiles.includes(name))) {
      const [expected, actual] = await Promise.all([
        readFile(path.join(sourceRoot, file)),
        readFile(path.join(copyRoot, file)),
      ]);
      if (!expected.equals(actual)) problems.push(`${copy}/${file} differs from ${skillsSource}/${file}`);
    }
  }
  return problems;
}

export async function syncSkillCopies(root) {
  for (const copy of skillCopies) {
    const target = path.join(root, copy);
    await rm(target, { recursive: true, force: true });
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(root, skillsSource), target, {
      recursive: true,
      filter: (source) => !['.DS_Store', '.omc'].includes(path.basename(source)),
    });
  }
}
