import { randomBytes } from 'node:crypto';
import { MCP_URL, SERVER_NAME } from './constants.mjs';

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function readTextIfExists(file, ctx) {
  try {
    return await ctx.fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// Decides how to add the MemoStem remote server to a Cursor-style
// `{ "mcpServers": { ... } }` file without touching any other entry.
// Statuses:
//   create     the file does not exist; `next` is the whole new document
//   add        the file exists without a memostem entry; `next` keeps every
//              existing key and adds only mcpServers.memostem
//   unchanged  a memostem entry already points at the MemoStem endpoint (its
//              other fields, such as headers, are kept as they are)
//   conflict   a memostem entry points somewhere else; it is left alone
//   invalid    the file is not a JSON object; it is left alone
// The existing entry is never echoed back, because it may hold credentials.
export function planMcpServersMerge(text) {
  const entry = { url: MCP_URL };
  if (text === null) return { status: 'create', next: { mcpServers: { [SERVER_NAME]: entry } } };
  let data;
  if (text.trim() === '') data = {};
  else {
    try {
      data = JSON.parse(text);
    } catch {
      return { status: 'invalid', reason: 'it is not valid JSON' };
    }
  }
  if (!isPlainObject(data)) return { status: 'invalid', reason: 'its top level is not a JSON object' };
  const servers = data.mcpServers;
  if (servers !== undefined && !isPlainObject(servers)) {
    return { status: 'invalid', reason: '"mcpServers" is not a JSON object' };
  }
  if (servers && Object.hasOwn(servers, SERVER_NAME)) {
    const existing = servers[SERVER_NAME];
    return isPlainObject(existing) && existing.url === MCP_URL
      ? { status: 'unchanged' }
      : { status: 'conflict' };
  }
  return { status: 'add', next: { ...data, mcpServers: { ...servers, [SERVER_NAME]: entry } } };
}

// Reads a Cursor-style config file and plans the merge, turning filesystem
// hazards (dangling symlinks, directories) into explicit `invalid` results so
// both `--dry-run` and execution report them accurately without aborting other hosts.
export async function inspectMcpServersFile(file, ctx) {
  let text;
  try {
    text = await ctx.fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      const link = await ctx.fs.lstat(file).catch(() => null);
      if (link?.isSymbolicLink()) return { status: 'invalid', reason: 'it is a symlink to a missing file' };
      text = null;
    } else if (error?.code === 'EISDIR') {
      return { status: 'invalid', reason: 'it is a directory, not a file' };
    } else {
      throw error;
    }
  }
  return planMcpServersMerge(text);
}

// A symlinked config (for example one managed in a dotfiles repository) is
// updated at its target so the link keeps working; a link to a missing file is
// refused rather than replaced by a regular file.
async function resolveWriteTarget(file, ctx) {
  try {
    return await ctx.fs.realpath(file);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    let isLink = false;
    try {
      isLink = (await ctx.fs.lstat(file)).isSymbolicLink();
    } catch {
      // Nothing at this path: a plain new file.
    }
    if (isLink) {
      throw Object.assign(new Error(`${file} is a symlink to a missing file; left unchanged`), { code: 'EDANGLINGLINK' });
    }
    return file;
  }
}

// Writes JSON through a temporary sibling and a rename so an interrupted run
// never leaves a half-written config, and keeps the original file mode.
export async function writeJsonAtomic(file, data, ctx) {
  await ctx.fs.mkdir(ctx.path.dirname(file), { recursive: true });
  const target = await resolveWriteTarget(file, ctx);
  let mode = 0o600;
  try {
    mode = (await ctx.fs.stat(target)).mode & 0o777;
  } catch {
    // New file: owner-only by default.
  }
  const temporary = `${target}.memostem-${process.pid}-${randomBytes(6).toString('hex')}.tmp`;
  await ctx.fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode });
  try {
    await ctx.fs.rename(temporary, target);
  } catch (error) {
    await ctx.fs.rm(temporary, { force: true });
    throw error;
  }
}

// OpenCode keeps remote servers under `mcp.servers` (current releases) or
// directly under `mcp` (older releases). Returns true, false, or null when the
// file cannot be read as plain JSON (for example JSONC with comments).
export function opencodeHasServer(text) {
  if (text === null) return false;
  try {
    const data = JSON.parse(text);
    const mcp = isPlainObject(data) ? data.mcp : undefined;
    if (!isPlainObject(mcp)) return false;
    return Object.hasOwn(mcp, SERVER_NAME) || (isPlainObject(mcp.servers) && Object.hasOwn(mcp.servers, SERVER_NAME));
  } catch {
    return null;
  }
}

// A skill directory may be replaced only when it is missing or already holds
// the MemoStem skill as a regular directory; symlinks, files, and anything
// else named "memostem" belong to the user and are left untouched.
export async function skillTargetState(dest, ctx) {
  let stats;
  try {
    stats = await ctx.fs.lstat(dest);
  } catch (error) {
    if (error?.code === 'ENOENT') return 'install';
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) return 'conflict';
  const skillFile = ctx.path.join(dest, 'SKILL.md');
  const skillStats = await ctx.fs.lstat(skillFile).catch(() => null);
  if (!skillStats?.isFile()) return 'conflict';
  const skill = await readTextIfExists(skillFile, ctx);
  if (skill !== null && /^name:\s*["']?memostem["']?\s*$/mu.test(skill)) return 'update';
  return 'conflict';
}
