import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { inspectMcpServersFile, opencodeHasServer, planMcpServersMerge, skillTargetState, writeJsonAtomic } from '../src/config-files.mjs';
import { MCP_URL, cursorDeepLink } from '../src/constants.mjs';
import { makeContext, makeSandbox } from './helpers.mjs';

test('a missing Cursor config is created with only the memostem server', () => {
  assert.deepEqual(planMcpServersMerge(null), {
    status: 'create',
    next: { mcpServers: { memostem: { url: MCP_URL } } },
  });
});

test('existing keys and servers are preserved when memostem is added', () => {
  const existing = {
    theme: 'dark',
    mcpServers: {
      github: { command: 'docker', args: ['run', 'ghcr.io/github/mcp'], env: { GITHUB_TOKEN: '${env:GITHUB_TOKEN}' } },
    },
  };
  const result = planMcpServersMerge(JSON.stringify(existing));
  assert.equal(result.status, 'add');
  assert.deepEqual(result.next, {
    theme: 'dark',
    mcpServers: { ...existing.mcpServers, memostem: { url: MCP_URL } },
  });
  assert.deepEqual(planMcpServersMerge('{"other":1}').next, { other: 1, mcpServers: { memostem: { url: MCP_URL } } });
  assert.deepEqual(planMcpServersMerge('  \n').next, { mcpServers: { memostem: { url: MCP_URL } } });
});

test('an existing memostem entry is never overwritten', () => {
  const sameUrl = { mcpServers: { memostem: { url: MCP_URL, headers: { Authorization: 'Bearer ${env:MEMOSTEM_MCP_TOKEN}' } } } };
  assert.deepEqual(planMcpServersMerge(JSON.stringify(sameUrl)), { status: 'unchanged' });
  const otherUrl = { mcpServers: { memostem: { url: 'https://example.test/mcp' } } };
  assert.deepEqual(planMcpServersMerge(JSON.stringify(otherUrl)), { status: 'conflict' });
  assert.deepEqual(planMcpServersMerge('{"mcpServers":{"memostem":"x"}}'), { status: 'conflict' });
});

test('invalid documents are refused instead of being rewritten', () => {
  for (const text of ['{', '[]', '"text"', 'null', '{"mcpServers":[]}', '{"mcpServers":"x"}', '// comment\n{}']) {
    assert.equal(planMcpServersMerge(text).status, 'invalid', text);
  }
});

test('atomic writes create parent folders, keep the file mode, and leave no temp file', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  const file = path.join(sandbox.home, 'nested', 'dir', 'mcp.json');
  await writeJsonAtomic(file, { a: 1 }, ctx);
  assert.equal(await readFile(file, 'utf8'), '{\n  "a": 1\n}\n');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await chmod(file, 0o640);
  await writeJsonAtomic(file, { b: 2 }, ctx);
  assert.equal((await stat(file)).mode & 0o777, 0o640);
  assert.deepEqual(await readdir(path.dirname(file)), ['mcp.json']);
});

test('a symlinked config is updated at its target and the link is kept', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  const target = path.join(sandbox.root, 'dotfiles', 'cursor-mcp.json');
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, '{}', { mode: 0o644 });
  await chmod(target, 0o644);
  const link = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(target, link);
  await writeJsonAtomic(link, { a: 1 }, ctx);
  assert.equal((await lstat(link)).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), { a: 1 });
  assert.equal((await stat(target)).mode & 0o777, 0o644);
  assert.deepEqual(await readdir(path.dirname(target)), ['cursor-mcp.json']);
});

test('a symlink to a missing file is refused, not replaced', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  const link = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(path.join(sandbox.root, 'missing.json'), link);
  await assert.rejects(writeJsonAtomic(link, { a: 1 }, ctx), { code: 'EDANGLINGLINK' });
  assert.equal((await lstat(link)).isSymbolicLink(), true);
});

test('OpenCode server detection reads current and legacy layouts', () => {
  assert.equal(opencodeHasServer(null), false);
  assert.equal(opencodeHasServer('{}'), false);
  assert.equal(opencodeHasServer('{"mcp":{"servers":{"memostem":{"type":"remote"}}}}'), true);
  assert.equal(opencodeHasServer('{"mcp":{"memostem":{"type":"remote"}}}'), true);
  assert.equal(opencodeHasServer('{"mcp":{"servers":{"other":{}}}}'), false);
  assert.equal(opencodeHasServer('{ // jsonc\n}'), null);
});

test('skill targets are installed, updated, or protected', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  const dest = path.join(sandbox.home, 'skills', 'memostem');
  assert.equal(await skillTargetState(dest, ctx), 'install');
  await mkdir(dest, { recursive: true });
  assert.equal(await skillTargetState(dest, ctx), 'conflict');
  await writeFile(path.join(dest, 'SKILL.md'), '---\nname: "someone-else"\n---\n');
  assert.equal(await skillTargetState(dest, ctx), 'conflict');
  await writeFile(path.join(dest, 'SKILL.md'), '---\nname: "memostem"\ndescription: x\n---\n');
  assert.equal(await skillTargetState(dest, ctx), 'update');

  // A regular file or symlink at the skill path is treated as a protected conflict.
  const fileDest = path.join(sandbox.home, 'skills', 'file-memostem');
  await writeFile(fileDest, 'user file');
  assert.equal(await skillTargetState(fileDest, ctx), 'conflict');

  const linkDest = path.join(sandbox.home, 'skills', 'link-memostem');
  await symlink(dest, linkDest);
  assert.equal(await skillTargetState(linkDest, ctx), 'conflict');

  const danglingDest = path.join(sandbox.home, 'skills', 'dangling-memostem');
  await symlink(path.join(sandbox.root, 'missing-skill'), danglingDest);
  assert.equal(await skillTargetState(danglingDest, ctx), 'conflict');
});

test('inspectMcpServersFile reports dangling symlinks and directories as invalid', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  const link = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(path.join(sandbox.root, 'missing.json'), link);
  assert.deepEqual(await inspectMcpServersFile(link, ctx), {
    status: 'invalid',
    reason: 'it is a symlink to a missing file',
  });
  const dir = path.join(sandbox.home, '.cursor', 'dir-mcp.json');
  await mkdir(dir, { recursive: true });
  assert.deepEqual(await inspectMcpServersFile(dir, ctx), {
    status: 'invalid',
    reason: 'it is a directory, not a file',
  });
});

test('the Cursor deep link encodes the remote server config', () => {
  const link = new URL(cursorDeepLink());
  assert.equal(link.protocol, 'cursor:');
  assert.equal(link.host, 'anysphere.cursor-deeplink');
  assert.equal(link.pathname, '/mcp/install');
  assert.equal(link.searchParams.get('name'), 'memostem');
  assert.deepEqual(JSON.parse(Buffer.from(link.searchParams.get('config'), 'base64').toString('utf8')), { url: MCP_URL });
});
