import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { defaultContext, main } from '../src/cli.mjs';
import { MCP_URL } from '../src/constants.mjs';
import { fakeSecret, makeContext, makeSandbox, skillSource } from './helpers.mjs';

const expectedCommands = {
  claude: [
    ['claude', 'plugin', 'marketplace', 'add', 'girapphe/memostem-plugins'],
    ['claude', 'plugin', 'install', 'memostem@memostem'],
  ],
  codex: [
    ['codex', 'plugin', 'marketplace', 'add', 'girapphe/memostem-plugins', '--ref', 'main'],
    ['codex', 'plugin', 'add', 'memostem@memostem'],
    ['codex', 'mcp', 'login', 'memostem', '--scopes', 'knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status'],
  ],
  antigravity: [
    ['agy', 'plugin', 'install', 'https://github.com/girapphe/memostem-plugins/tree/main/plugins/hosts/antigravity'],
  ],
  gemini: [
    ['gemini', 'extensions', 'install', 'https://github.com/girapphe/memostem-plugins'],
  ],
  cursor: [],
  opencode: [
    ['opencode', 'mcp', 'add', 'memostem', '--url', MCP_URL, '--global'],
  ],
  dsh: [
    ['dsh', 'plugin', '--profile', 'web', 'add', '@girapphe/dsh-plugin-memostem'],
  ],
};

async function listTree(directory) {
  const entries = [];
  for (const entry of await readdir(directory, { withFileTypes: true, recursive: true })) {
    entries.push(path.relative(directory, path.join(entry.parentPath, entry.name)));
  }
  return entries.sort();
}

test('dry run prints every command and file change, then runs and writes nothing', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '--dry-run', '--host', 'all'], ctx), 0);
  const output = ctx.stdout.text;
  for (const commands of Object.values(expectedCommands)) {
    for (const command of commands) assert.ok(output.includes(`$ ${command.join(' ')}`), command.join(' '));
  }
  assert.ok(output.includes(`create ${path.join(sandbox.home, '.cursor', 'mcp.json')}`));
  assert.ok(output.includes('cursor://anysphere.cursor-deeplink/mcp/install?name=memostem&config='));
  assert.ok(output.includes(`install the memostem skill to ${path.join(sandbox.home, '.config', 'opencode', 'skills', 'memostem')}`));
  assert.ok(output.includes('opencode mcp auth memostem'));
  assert.ok(output.includes('https://www.memostem.com/settings'));
  assert.ok(output.includes('Dry run: nothing was run or written.'));
  assert.equal(ctx.runs.length, 0);
  assert.deepEqual(await listTree(sandbox.home), []);
});

test('dry run with an existing Cursor config describes the merge and leaves it untouched', async (t) => {
  const sandbox = await makeSandbox(t);
  const file = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(file), { recursive: true });
  const original = '{"mcpServers":{"other":{"url":"https://example.test/mcp"}}}';
  await writeFile(file, original);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '--dry-run', '--host', 'grok-build'], ctx), 0);
  assert.ok(ctx.stdout.text.includes(`add mcpServers.memostem to ${file} (other entries are kept)`));
  assert.equal(await readFile(file, 'utf8'), original);
});

test('without --host only detected hosts are planned', async (t) => {
  const sandbox = await makeSandbox(t);
  await sandbox.addBinary('gemini');
  await sandbox.addBinary('dsh');
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '--dry-run'], ctx), 0);
  assert.match(ctx.stdout.text, /Gemini CLI \[gemini\]/u);
  assert.match(ctx.stdout.text, /DeepSeek Harness \(dsh\) \[dsh\]/u);
  assert.match(ctx.stdout.text, /The MemoStem dsh plugin authenticates with a token, not OAuth\./u);
  assert.doesNotMatch(ctx.stdout.text, /Claude Code \[claude\]/u);
});

test('install with nothing detected and no --host fails clearly', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install'], ctx), 1);
  assert.match(ctx.stdout.text, /No supported host detected/u);
  assert.equal(ctx.runs.length, 0);
});

test('a non-interactive run without --yes changes nothing', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '--host', 'cursor,claude'], ctx), 1);
  assert.match(ctx.stdout.text, /Re-run with --yes/u);
  assert.equal(ctx.runs.length, 0);
  assert.deepEqual(await listTree(sandbox.home), []);
});

test('an interactive run asks a yes/no question and honours a refusal', async (t) => {
  const sandbox = await makeSandbox(t);
  const questions = [];
  const ctx = makeContext(sandbox, {
    stdin: { isTTY: true },
    confirm: async (question) => { questions.push(question); return false; },
  });
  assert.equal(await main(['install', '--host', 'claude'], ctx), 1);
  assert.deepEqual(questions, ['Apply this plan? [y/N] ']);
  assert.equal(ctx.runs.length, 0);

  const accepted = makeContext(sandbox, { stdin: { isTTY: true }, confirm: async () => true });
  assert.equal(await main(['install', '--host', 'claude'], accepted), 0);
  assert.deepEqual(accepted.runs, expectedCommands.claude);
});

test('--yes runs the exact host commands in order', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '--yes', '--host', 'all'], ctx), 0);
  assert.deepEqual(ctx.runs, Object.values(expectedCommands).flat());
  assert.match(ctx.stdout.text, /Summary:/u);
});

test('Cursor install merges into mcp.json without touching other entries', async (t) => {
  const sandbox = await makeSandbox(t);
  const file = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(file), { recursive: true });
  const existing = { mcpServers: { other: { command: 'npx', args: ['-y', 'other-mcp'] } }, extra: true };
  await writeFile(file, JSON.stringify(existing));
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'grok'], ctx), 0);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    ...existing,
    mcpServers: { ...existing.mcpServers, memostem: { url: MCP_URL } },
  });
  assert.equal(ctx.runs.length, 0);

  // A second run is a no-op.
  const again = makeContext(sandbox);
  const before = await readFile(file, 'utf8');
  assert.equal(await main(['install', '-y', '--host', 'cursor'], again), 0);
  assert.match(again.stdout.text, /already has the memostem server; left unchanged/u);
  assert.equal(await readFile(file, 'utf8'), before);
});

test('Cursor install through a symlinked mcp.json updates the target and keeps the link', async (t) => {
  const sandbox = await makeSandbox(t);
  const target = path.join(sandbox.root, 'dotfiles', 'mcp.json');
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, JSON.stringify({ mcpServers: { other: { url: 'https://example.test/mcp' } } }));
  const link = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(target, link);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'cursor'], ctx), 0);
  assert.equal((await lstat(link)).isSymbolicLink(), true);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(target, 'utf8')).mcpServers), ['other', 'memostem']);
});

test('a dangling mcp.json symlink is flagged in dry-run, fails Cursor, and is left in place', async (t) => {
  const sandbox = await makeSandbox(t);
  const link = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(path.join(sandbox.root, 'gone.json'), link);

  const dry = makeContext(sandbox);
  assert.equal(await main(['install', '--dry-run', '--host', 'cursor'], dry), 0);
  assert.match(dry.stdout.text, /symlink to a missing file; left unchanged/u);

  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'cursor'], ctx), 1);
  assert.match(ctx.stdout.text, /symlink to a missing file; left unchanged/u);
  assert.equal((await lstat(link)).isSymbolicLink(), true);
});

test('a Cursor config with a conflicting memostem URL warns and leaves it untouched', async (t) => {
  const sandbox = await makeSandbox(t);
  const file = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(file), { recursive: true });
  const original = JSON.stringify({ mcpServers: { memostem: { url: 'https://example.test/mcp' } } });
  await writeFile(file, original);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'cursor'], ctx), 0);
  assert.match(ctx.stdout.text, /has a different memostem entry; left unchanged/u);
  assert.match(ctx.stdout.text, /warning Grok Build \/ Cursor/u);
  assert.equal(await readFile(file, 'utf8'), original);
});

test('a directory at ~/.cursor/mcp.json fails Cursor without aborting other hosts', async (t) => {
  const sandbox = await makeSandbox(t);
  const file = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(file, { recursive: true });
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'cursor,dsh'], ctx), 1);
  assert.match(ctx.stdout.text, /it is a directory, not a file; left unchanged/u);
  assert.match(ctx.stdout.text, /failed +Grok Build \/ Cursor/u);
  assert.match(ctx.stdout.text, /ok +DeepSeek Harness/u);
});

test('a Cursor config that is not valid JSON is reported and left alone', async (t) => {
  const sandbox = await makeSandbox(t);
  const file = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, '{ not json');
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'cursor'], ctx), 1);
  assert.match(ctx.stdout.text, /it is not valid JSON; left unchanged/u);
  assert.match(ctx.stdout.text, /failed +Grok Build \/ Cursor/u);
  assert.equal(await readFile(file, 'utf8'), '{ not json');
});

test('OpenCode install adds the server, copies the skill, and keeps an existing server', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'opencode'], ctx), 0);
  assert.deepEqual(ctx.runs, expectedCommands.opencode);
  const dest = path.join(sandbox.home, '.config', 'opencode', 'skills', 'memostem');
  assert.deepEqual(await listTree(dest), await listTree(skillSource));
  assert.deepEqual(await readFile(path.join(dest, 'SKILL.md')), await readFile(path.join(skillSource, 'SKILL.md')));

  // A stale file from an older skill version is removed on update.
  await writeFile(path.join(dest, 'stale.md'), 'old');
  const configFile = path.join(sandbox.home, '.config', 'opencode', 'opencode.json');
  await writeFile(configFile, JSON.stringify({ mcp: { servers: { memostem: { type: 'remote', url: MCP_URL } } } }));
  const again = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'opencode'], again), 0);
  assert.deepEqual(again.runs, []);
  assert.match(again.stdout.text, /already configured/u);
  assert.deepEqual(await listTree(dest), await listTree(skillSource));
});

test('OpenCode honours XDG_CONFIG_HOME and never replaces a foreign skill folder', async (t) => {
  const sandbox = await makeSandbox(t);
  const xdg = path.join(sandbox.root, 'xdg');
  const dest = path.join(xdg, 'opencode', 'skills', 'memostem');
  await mkdir(dest, { recursive: true });
  await writeFile(path.join(dest, 'SKILL.md'), '---\nname: "mine"\n---\n');
  const ctx = makeContext(sandbox, { env: { PATH: sandbox.bin, XDG_CONFIG_HOME: xdg } });
  assert.equal(await main(['install', '-y', '--host', 'opencode'], ctx), 0);
  assert.match(ctx.stdout.text, /exists but is not the MemoStem skill; left unchanged/u);
  assert.equal(await readFile(path.join(dest, 'SKILL.md'), 'utf8'), '---\nname: "mine"\n---\n');
  assert.match(ctx.stdout.text, /warning OpenCode/u);
});

test('home and config paths with spaces are planned and written as given', async (t) => {
  const sandbox = await makeSandbox(t);
  const home = path.join(sandbox.root, 'My Home', 'with spaces');
  await mkdir(home, { recursive: true });
  const ctx = makeContext(sandbox, { homedir: home });
  assert.equal(await main(['install', '--dry-run', '--host', 'cursor,opencode'], ctx), 0);
  assert.ok(ctx.stdout.text.includes(`create ${path.join(home, '.cursor', 'mcp.json')}`));
  assert.ok(ctx.stdout.text.includes(`install the memostem skill to ${path.join(home, '.config', 'opencode', 'skills', 'memostem')}`));

  const applied = makeContext(sandbox, { homedir: home });
  assert.equal(await main(['install', '-y', '--host', 'cursor,opencode'], applied), 0);
  assert.deepEqual(JSON.parse(await readFile(path.join(home, '.cursor', 'mcp.json'), 'utf8')), { mcpServers: { memostem: { url: MCP_URL } } });
  assert.deepEqual(
    await listTree(path.join(home, '.config', 'opencode', 'skills', 'memostem')),
    await listTree(skillSource),
  );
});

test('OpenCode protects a symlinked or regular-file skill target without crashing', async (t) => {
  const sandbox = await makeSandbox(t);
  const dest = path.join(sandbox.home, '.config', 'opencode', 'skills', 'memostem');
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, 'not a directory');
  const fileCtx = makeContext(sandbox);
  assert.equal(await main(['install', '--dry-run', '--host', 'opencode'], fileCtx), 0);
  assert.match(fileCtx.stdout.text, /exists but is not the MemoStem skill; left unchanged/u);

  const linkSandbox = await makeSandbox(t);
  const target = path.join(linkSandbox.root, 'dotfiles-skill');
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, 'SKILL.md'), '---\nname: "memostem"\n---\n');
  const linkDest = path.join(linkSandbox.home, '.config', 'opencode', 'skills', 'memostem');
  await mkdir(path.dirname(linkDest), { recursive: true });
  await symlink(target, linkDest);
  const linkCtx = makeContext(linkSandbox);
  assert.equal(await main(['install', '-y', '--host', 'opencode'], linkCtx), 0);
  assert.match(linkCtx.stdout.text, /exists but is not the MemoStem skill; left unchanged/u);
  assert.equal((await lstat(linkDest)).isSymbolicLink(), true);
});

test('an OpenCode config that is not plain JSON still gets the add command', async (t) => {
  const sandbox = await makeSandbox(t);
  const configFile = path.join(sandbox.home, '.config', 'opencode', 'opencode.jsonc');
  await mkdir(path.dirname(configFile), { recursive: true });
  // JSONC: the installer cannot parse it, so OpenCode itself applies the change.
  await writeFile(configFile, '{\n  // comment\n  "mcp": {}\n}\n');
  const ctx = makeContext(sandbox);
  assert.equal(await main(['install', '-y', '--host', 'opencode'], ctx), 0);
  assert.deepEqual(ctx.runs, expectedCommands.opencode);
  assert.equal(await readFile(configFile, 'utf8'), '{\n  // comment\n  "mcp": {}\n}\n');
});

test('a failing required command stops that host, continues the others, and exits 1', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox, {
    run: async (command, args) => {
      ctx.runs.push([command, ...args]);
      if (command === 'codex' && args[1] === 'add') return { status: 3 };
      if (command === 'gemini') return { status: null, error: Object.assign(new Error('spawn gemini ENOENT'), { code: 'ENOENT' }) };
      return { status: 0 };
    },
  });
  assert.equal(await main(['install', '-y', '--host', 'codex,gemini,dsh'], ctx), 1);
  assert.deepEqual(ctx.runs, [
    expectedCommands.codex[0],
    expectedCommands.codex[1],
    expectedCommands.gemini[0],
    expectedCommands.dsh[0],
  ]);
  assert.match(ctx.stdout.text, /x exited with 3/u);
  assert.match(ctx.stdout.text, /gemini was not found on PATH/u);
  assert.match(ctx.stdout.text, /failed +Codex/u);
  assert.match(ctx.stdout.text, /ok +DeepSeek Harness/u);
});

test('an optional marketplace step may fail without failing the host', async (t) => {
  const sandbox = await makeSandbox(t);
  const ctx = makeContext(sandbox, {
    run: async (command, args) => {
      ctx.runs.push([command, ...args]);
      return { status: args[1] === 'marketplace' ? 1 : 0 };
    },
  });
  assert.equal(await main(['install', '-y', '--host', 'claude'], ctx), 0);
  assert.deepEqual(ctx.runs, expectedCommands.claude);
  assert.match(ctx.stdout.text, /continuing/u);
  assert.match(ctx.stdout.text, /warning Claude Code/u);
});

test('no secret is read, prompted for, or printed', async (t) => {
  const sandbox = await makeSandbox(t);
  for (const name of ['claude', 'codex', 'agy', 'gemini', 'opencode', 'dsh']) await sandbox.addBinary(name);
  // Existing configs that hold credentials must never be echoed.
  const cursorFile = path.join(sandbox.home, '.cursor', 'mcp.json');
  await mkdir(path.dirname(cursorFile), { recursive: true });
  await writeFile(cursorFile, JSON.stringify({ mcpServers: { memostem: { url: 'https://example.test/mcp', headers: { Authorization: `Bearer ${fakeSecret}` } } } }));
  const opencodeFile = path.join(sandbox.home, '.config', 'opencode', 'opencode.json');
  await mkdir(path.dirname(opencodeFile), { recursive: true });
  await writeFile(opencodeFile, JSON.stringify({ mcp: { servers: { memostem: { type: 'remote', url: MCP_URL, headers: { Authorization: `Bearer ${fakeSecret}` } } } } }));

  const questions = [];
  const envReads = new Set();
  const env = new Proxy({ PATH: sandbox.bin, MEMOSTEM_MCP_TOKEN: fakeSecret, OPENAI_API_KEY: fakeSecret }, {
    get(target, key) { envReads.add(String(key)); return target[key]; },
  });
  for (const argv of [['status'], ['install', '--dry-run'], ['install', '--yes'], ['--help']]) {
    const ctx = makeContext(sandbox, {
      env,
      stdin: { isTTY: true },
      confirm: async (question) => { questions.push(question); return true; },
    });
    await main(argv, ctx);
    assert.ok(!ctx.stdout.text.includes(fakeSecret), `stdout of ${argv.join(' ')}`);
    assert.ok(!ctx.stderr.text.includes(fakeSecret), `stderr of ${argv.join(' ')}`);
    for (const run of ctx.runs) assert.ok(!run.join(' ').includes(fakeSecret));
  }
  assert.deepEqual(questions, [], '--yes and --dry-run never prompt');
  for (const key of envReads) assert.ok(['PATH', 'Path', 'PATHEXT', 'XDG_CONFIG_HOME'].includes(key), `read env ${key}`);
  // The credential-bearing entries are unchanged on disk.
  assert.ok((await readFile(cursorFile, 'utf8')).includes(fakeSecret));
  assert.ok((await readFile(opencodeFile, 'utf8')).includes(fakeSecret));
});

test('the only interactive question is a yes/no confirmation', async () => {
  const sources = await Promise.all(['cli.mjs', 'execute.mjs', 'plan.mjs', 'hosts.mjs', 'config-files.mjs', 'constants.mjs']
    .map((name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8')));
  const all = sources.join('\n');
  assert.equal((all.match(/\.question\(/gu) ?? []).length, 1);
  assert.doesNotMatch(all, /process\.env\.[A-Z_]*(TOKEN|SECRET|KEY)/u);
  assert.doesNotMatch(all, /console\.(log|error|warn)/u);
});

test('the real runner reports exit codes and a missing command without a shell', async () => {
  const { run } = defaultContext();
  assert.deepEqual(await run(process.execPath, ['-e', 'process.exit(0)']), { status: 0, signal: null });
  assert.equal((await run(process.execPath, ['-e', 'process.exit(3)'])).status, 3);
  const missing = await run('memostem-test-command-that-does-not-exist', []);
  assert.equal(missing.status, null);
  assert.equal(missing.error.code, 'ENOENT');
});
