import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { HELP, VERSION, main } from '../src/cli.mjs';
import { UsageError, resolveHostIds } from '../src/hosts.mjs';
import { makeContext, makeSandbox } from './helpers.mjs';

test('version matches the package manifest', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, manifest.version);
  const sandbox = await makeSandbox();
  try {
    for (const flag of ['--version', '-v']) {
      const ctx = makeContext(sandbox);
      assert.equal(await main([flag], ctx), 0);
      assert.equal(ctx.stdout.text, `${VERSION}\n`);
    }
  } finally {
    await sandbox.cleanup();
  }
});

test('help is printed for --help, -h, and no command', async () => {
  const sandbox = await makeSandbox();
  try {
    for (const argv of [['--help'], ['-h'], [], ['install', '--help']]) {
      const ctx = makeContext(sandbox);
      assert.equal(await main(argv, ctx), 0);
      assert.ok(ctx.stdout.text.includes('memostem install [options]'), argv.join(' '));
      assert.equal(ctx.runs.length, 0);
    }
    assert.match(HELP, /never\s+asks for, reads, stores, or prints API tokens/u);
  } finally {
    await sandbox.cleanup();
  }
});

test('usage errors exit 2 without running anything', async () => {
  const sandbox = await makeSandbox();
  try {
    for (const [argv, message] of [
      [['frobnicate'], /unknown command "frobnicate"/u],
      [['install', '--bogus'], /Unknown option '--bogus'/u],
      [['install', '--host'], /argument missing/u],
      [['install', '--host', 'vim'], /unknown host "vim"/u],
      [['install', '--host', ','], /at least one host/u],
      [['install', 'extra'], /unexpected argument "extra"/u],
      [['status', '--host', 'claude'], /--host is only valid with install/u],
      [['status', '--dry-run'], /--dry-run is only valid with install/u],
    ]) {
      const ctx = makeContext(sandbox);
      assert.equal(await main(argv, ctx), 2, argv.join(' '));
      assert.match(ctx.stderr.text, message, argv.join(' '));
      assert.equal(ctx.runs.length, 0);
    }
  } finally {
    await sandbox.cleanup();
  }
});

test('host lists accept commas, repeats, aliases, case, and all', () => {
  assert.deepEqual(resolveHostIds(['codex,claude']), ['claude', 'codex']);
  assert.deepEqual(resolveHostIds(['dsh', 'Claude-Code', ' gemini-cli ']), ['claude', 'gemini', 'dsh']);
  for (const alias of ['grok', 'grok-build', 'grok-bot', 'cursor']) {
    assert.deepEqual(resolveHostIds([alias]), ['cursor'], alias);
  }
  assert.deepEqual(resolveHostIds(['agy']), ['antigravity']);
  assert.deepEqual(resolveHostIds(['grok,cursor,grok-bot']), ['cursor']);
  assert.deepEqual(
    resolveHostIds(['all']),
    ['claude', 'codex', 'antigravity', 'gemini', 'cursor', 'opencode', 'dsh'],
  );
  assert.throws(() => resolveHostIds(['nope']), UsageError);
  assert.throws(() => resolveHostIds(['']), UsageError);
});
