import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { HELP, VERSION, confirmPrompt, main } from '../src/cli.mjs';
import { UsageError, resolveHostIds } from '../src/hosts.mjs';
import { makeContext, makeSandbox } from './helpers.mjs';

test('version matches the package manifest', async (t) => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, manifest.version);
  const sandbox = await makeSandbox(t);
  for (const flag of ['--version', '-v']) {
    const ctx = makeContext(sandbox);
    assert.equal(await main([flag], ctx), 0);
    assert.equal(ctx.stdout.text, `${VERSION}\n`);
  }
});

test('help is printed for --help, -h, and no command', async (t) => {
  const sandbox = await makeSandbox(t);
  for (const argv of [['--help'], ['-h'], [], ['install', '--help']]) {
    const ctx = makeContext(sandbox);
    assert.equal(await main(argv, ctx), 0);
    assert.ok(ctx.stdout.text.includes('memostem install [options]'), argv.join(' '));
    assert.equal(ctx.runs.length, 0);
  }
  assert.match(HELP, /never\s+asks for, reads, stores, or prints API tokens/u);
});

test('usage errors exit 2 without running anything', async (t) => {
  const sandbox = await makeSandbox(t);
  for (const [argv, message] of [
    [['frobnicate'], /unknown command "frobnicate"/u],
    [['install', '--bogus'], /--bogus/u],
    [['install', '--host'], /--host/u],
    [['install', '--host', 'vim'], /unknown host "vim"/u],
    [['install', '--host', ','], /at least one host/u],
    [['install', 'extra'], /unexpected argument "extra"/u],
    [['status', '--host', 'claude'], /--host is only valid with install/u],
    [['status', '--dry-run'], /--dry-run is only valid with install/u],
    [['status', '--version'], /--version cannot be used with "status"/u],
    [['install', '--version'], /--version cannot be used with "install"/u],
    [['install', '-v'], /--version cannot be used with "install"/u],
    [['--version', '--yes'], /--yes cannot be used with --version/u],
    [['--dry-run'], /--dry-run requires the install command/u],
    [['--host', 'claude'], /--host requires the install command/u],
    [['--yes'], /--yes requires the install command/u],
  ]) {
    const ctx = makeContext(sandbox);
    assert.equal(await main(argv, ctx), 2, argv.join(' '));
    assert.match(ctx.stderr.text, message, argv.join(' '));
    assert.equal(ctx.runs.length, 0);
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

test('confirmPrompt accepts y/yes, declines n/blank, and cancels cleanly on EOF', async () => {
  for (const [text, expected] of [['y\n', true], ['YES\n', true], ['n\n', false], ['\n', false], [null, false]]) {
    const input = new PassThrough();
    const output = new PassThrough();
    const pending = confirmPrompt('Apply this plan? [y/N] ', input, output);
    if (text === null) input.end();
    else input.end(text);
    assert.equal(await pending, expected, JSON.stringify(text));
  }
});
