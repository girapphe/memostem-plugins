import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const skillSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'memostem');

// A credential-shaped value assembled at runtime, so the repository secret
// scan never sees a literal token in this file.
export const fakeSecret = ['memostem', 'mcp', 'Zx9'.repeat(8)].join('_');

// Temporary home and PATH directories, removed when the test `t` ends.
export async function makeSandbox(t) {
  const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'memostem-cli-test-'));
  t.after(() => fsPromises.rm(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  await fsPromises.mkdir(home, { recursive: true });
  await fsPromises.mkdir(bin, { recursive: true });
  return {
    root,
    home,
    bin,
    async addBinary(name) {
      const file = path.join(bin, name);
      await fsPromises.writeFile(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      return file;
    },
  };
}

function sink() {
  let text = '';
  return { write: (chunk) => { text += chunk; return true; }, get text() { return text; } };
}

export function makeContext(sandbox, overrides = {}) {
  const stdout = sink();
  const stderr = sink();
  const runs = [];
  const ctx = {
    env: { PATH: sandbox.bin, MEMOSTEM_MCP_TOKEN: fakeSecret },
    platform: 'linux',
    homedir: sandbox.home,
    path,
    fs: fsPromises,
    stdin: { isTTY: false },
    stdout,
    stderr,
    skillSource,
    runs,
    run: async (command, args) => {
      runs.push([command, ...args]);
      return { status: 0 };
    },
    confirm: async () => false,
    ...overrides,
  };
  return ctx;
}
