import assert from 'node:assert/strict';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../src/cli.mjs';
import { detectHosts, findExecutable } from '../src/hosts.mjs';
import { makeContext, makeSandbox } from './helpers.mjs';

test('nothing is detected on an empty PATH and home', async () => {
  const sandbox = await makeSandbox();
  try {
    const results = await detectHosts(makeContext(sandbox));
    assert.equal(results.length, 7);
    assert.ok(results.every((result) => !result.detected));
  } finally {
    await sandbox.cleanup();
  }
});

test('hosts are detected from PATH executables and the ~/.cursor directory', async () => {
  const sandbox = await makeSandbox();
  try {
    await sandbox.addBinary('claude');
    await sandbox.addBinary('agy');
    await sandbox.addBinary('dsh');
    await mkdir(path.join(sandbox.home, '.cursor'));
    const results = Object.fromEntries((await detectHosts(makeContext(sandbox))).map((result) => [result.id, result]));
    assert.equal(results.claude.detected, true);
    assert.equal(results.antigravity.detected, true);
    assert.equal(results.dsh.detected, true);
    assert.equal(results.cursor.detected, true);
    assert.match(results.cursor.evidence[0], /\.cursor exists$/u);
    assert.equal(results.codex.detected, false);
    assert.equal(results.opencode.detected, false);
  } finally {
    await sandbox.cleanup();
  }
});

test('grok or cursor binaries detect the Grok Build / Cursor host', async () => {
  for (const binary of ['grok', 'cursor', 'cursor-agent']) {
    const sandbox = await makeSandbox();
    try {
      await sandbox.addBinary(binary);
      const cursor = (await detectHosts(makeContext(sandbox))).find((result) => result.id === 'cursor');
      assert.equal(cursor.detected, true, binary);
    } finally {
      await sandbox.cleanup();
    }
  }
});

test('non-executable files and directories on PATH are ignored', async () => {
  const sandbox = await makeSandbox();
  try {
    await writeFile(path.join(sandbox.bin, 'codex'), 'not executable', { mode: 0o644 });
    await chmod(path.join(sandbox.bin, 'codex'), 0o644);
    await mkdir(path.join(sandbox.bin, 'gemini'));
    const ctx = makeContext(sandbox);
    assert.equal(await findExecutable('codex', ctx), null);
    assert.equal(await findExecutable('gemini', ctx), null);
  } finally {
    await sandbox.cleanup();
  }
});

test('Windows lookup uses PATHEXT and a semicolon PATH', async () => {
  const sandbox = await makeSandbox();
  try {
    await writeFile(path.join(sandbox.bin, 'opencode.CMD'), '@echo off\n');
    const ctx = makeContext(sandbox, {
      platform: 'win32',
      env: { Path: `;${sandbox.bin};`, PATHEXT: '.EXE;.CMD' },
    });
    assert.equal(await findExecutable('opencode', ctx), path.join(sandbox.bin, 'opencode.CMD'));
  } finally {
    await sandbox.cleanup();
  }
});

test('status reports detected hosts and spawns nothing', async () => {
  const sandbox = await makeSandbox();
  try {
    await sandbox.addBinary('opencode');
    const ctx = makeContext(sandbox);
    for (const command of ['status', 'detect']) {
      assert.equal(await main([command], ctx), 0);
    }
    assert.match(ctx.stdout.text, /\[x\] OpenCode \[opencode\]: opencode on PATH/u);
    assert.match(ctx.stdout.text, /\[ \] Claude Code \[claude\]: not found/u);
    assert.equal(ctx.runs.length, 0);
  } finally {
    await sandbox.cleanup();
  }
});
