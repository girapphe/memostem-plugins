import { constants } from 'node:fs';

export class UsageError extends Error {}

// Canonical order is also the order hosts are planned and installed in.
export const HOSTS = Object.freeze([
  { id: 'claude', label: 'Claude Code', binaries: ['claude'], dirs: [] },
  { id: 'codex', label: 'Codex', binaries: ['codex'], dirs: [] },
  { id: 'antigravity', label: 'Antigravity', binaries: ['agy'], dirs: [] },
  { id: 'gemini', label: 'Gemini CLI', binaries: ['gemini'], dirs: [] },
  { id: 'cursor', label: 'Grok Build / Cursor', binaries: ['cursor', 'cursor-agent', 'grok'], dirs: ['.cursor'] },
  { id: 'opencode', label: 'OpenCode', binaries: ['opencode'], dirs: [] },
  { id: 'dsh', label: 'DeepSeek Harness (dsh)', binaries: ['dsh'], dirs: [] },
]);

export const HOST_ALIASES = Object.freeze({
  'claude-code': 'claude',
  agy: 'antigravity',
  'gemini-cli': 'gemini',
  grok: 'cursor',
  'grok-build': 'cursor',
  'grok-bot': 'cursor',
  deepseek: 'dsh',
});

export function hostById(id) {
  return HOSTS.find((host) => host.id === id);
}

// Accepts repeated --host values, each possibly a comma-separated list.
// Returns canonical ids in canonical order, without duplicates.
export function resolveHostIds(values) {
  const wanted = new Set();
  for (const value of values) {
    for (const raw of String(value).split(',')) {
      const name = raw.trim().toLowerCase();
      if (!name) continue;
      if (name === 'all') {
        for (const host of HOSTS) wanted.add(host.id);
        continue;
      }
      const id = HOST_ALIASES[name] ?? name;
      if (!hostById(id)) {
        throw new UsageError(`unknown host "${raw.trim()}". Supported: ${supportedHostNames().join(', ')}`);
      }
      wanted.add(id);
    }
  }
  if (wanted.size === 0) throw new UsageError('--host needs at least one host name');
  return HOSTS.filter((host) => wanted.has(host.id)).map((host) => host.id);
}

export function supportedHostNames() {
  return [...HOSTS.map((host) => host.id), ...Object.keys(HOST_ALIASES), 'all'];
}

async function isExecutable(candidate, ctx) {
  try {
    const stats = await ctx.fs.stat(candidate);
    if (!stats.isFile()) return false;
    if (ctx.platform === 'win32') return true;
    await ctx.fs.access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(candidate, ctx) {
  try {
    return (await ctx.fs.stat(candidate)).isDirectory();
  } catch {
    return false;
  }
}

// PATH lookup without spawning anything, so detection is side-effect free.
export async function findExecutable(name, ctx) {
  const pathValue = ctx.env.PATH ?? ctx.env.Path ?? '';
  const separator = ctx.platform === 'win32' ? ';' : ':';
  const extensions = ctx.platform === 'win32'
    ? ['', ...(ctx.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)]
    : [''];
  for (const directory of pathValue.split(separator)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const candidate = ctx.path.join(directory, `${name}${extension}`);
      if (await isExecutable(candidate, ctx)) return candidate;
    }
  }
  return null;
}

export async function detectHost(host, ctx) {
  const evidence = [];
  for (const binary of host.binaries) {
    const found = await findExecutable(binary, ctx);
    if (found) evidence.push(`${binary} on PATH (${found})`);
  }
  for (const directory of host.dirs) {
    const candidate = ctx.path.join(ctx.homedir, directory);
    if (await isDirectory(candidate, ctx)) evidence.push(`${candidate} exists`);
  }
  return { id: host.id, label: host.label, detected: evidence.length > 0, evidence };
}

export async function detectHosts(ctx) {
  return Promise.all(HOSTS.map((host) => detectHost(host, ctx)));
}
