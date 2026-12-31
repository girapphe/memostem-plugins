import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { HOSTS, HOST_ALIASES, UsageError, detectHosts, resolveHostIds } from './hosts.mjs';
import { buildPlan, formatPlan } from './plan.mjs';
import { executePlan } from './execute.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')).version;

export const HELP = `memostem ${VERSION}: install MemoStem into the AI hosts on this machine.

Usage:
  memostem status                 Show which supported hosts are installed (alias: detect)
  memostem install [options]      Install MemoStem into detected or selected hosts
  memostem --help | --version

Install options:
  --host <list>   Hosts to install into, comma-separated or repeated. Default:
                  every detected host. Use "all" for every supported host.
  --dry-run       Print the plan (commands and config changes) and stop.
                  Nothing is run or written.
  --yes, -y       Apply the plan without asking for confirmation.

Hosts: ${HOSTS.map((host) => host.id).join(', ')}
Aliases: ${Object.entries(HOST_ALIASES).map(([alias, id]) => `${alias} -> ${id}`).join(', ')}

MemoStem sign-in always happens inside each host (OAuth). This installer never
asks for, reads, stores, or prints API tokens or other secrets.
`;

export async function confirmPrompt(question, input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input, output });
  const abortController = new AbortController();
  rl.once('close', () => abortController.abort());
  try {
    return /^y(es)?$/iu.test((await rl.question(question, { signal: abortController.signal })).trim());
  } catch (error) {
    if (error?.code === 'ABORT_ERR' || error?.code === 'ERR_USE_AFTER_CLOSE') return false;
    throw error;
  } finally {
    rl.close();
  }
}

// Everything that touches the machine goes through this context so tests can
// substitute PATH, the home directory, the filesystem, and process spawning.
export function defaultContext() {
  return {
    env: process.env,
    platform: process.platform,
    homedir: os.homedir(),
    path,
    fs: fsPromises,
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    skillSource: path.join(packageRoot, 'skills', 'memostem'),
    run: (command, args) => new Promise((resolve) => {
      // Arguments are passed as an array, never through a shell, except on
      // Windows where .cmd shims need one; every argument here is a constant.
      const child = spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
      child.on('error', (error) => resolve({ status: null, error }));
      child.on('close', (status, signal) => resolve({ status, signal }));
    }),
    confirm: (question) => confirmPrompt(question, process.stdin, process.stdout),
  };
}

function parse(argv) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        host: { type: 'string', multiple: true },
        'dry-run': { type: 'boolean' },
        yes: { type: 'boolean', short: 'y' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
}

async function status(ctx, out) {
  const results = await detectHosts(ctx);
  out('MemoStem host detection');
  for (const result of results) {
    out(`  [${result.detected ? 'x' : ' '}] ${result.label} [${result.id}]${result.detected ? `: ${result.evidence.join('; ')}` : ': not found'}`);
  }
  const found = results.filter((result) => result.detected).length;
  out(found > 0
    ? `${found} host(s) detected. Preview the install with: memostem install --dry-run`
    : 'No supported host detected. Choose one with: memostem install --host <name>');
  return 0;
}

async function install(values, ctx, out) {
  let hostIds;
  if (values.host) hostIds = resolveHostIds(values.host);
  else {
    hostIds = (await detectHosts(ctx)).filter((result) => result.detected).map((result) => result.id);
    if (hostIds.length === 0) {
      out('No supported host detected. Choose one with --host (for example --host claude), or run memostem status.');
      return 1;
    }
  }
  const plan = await buildPlan(hostIds, ctx);
  out(values['dry-run'] ? 'MemoStem install plan (dry run):' : 'MemoStem install plan:');
  for (const line of formatPlan(plan)) out(`  ${line}`);
  if (values['dry-run']) {
    out('Dry run: nothing was run or written.');
    return 0;
  }
  if (!values.yes) {
    if (!ctx.stdin.isTTY) {
      out('Not a terminal, so nothing was changed. Re-run with --yes to apply this plan.');
      return 1;
    }
    if (!await ctx.confirm('Apply this plan? [y/N] ')) {
      out('Cancelled. Nothing was changed.');
      return 1;
    }
  }
  const results = await executePlan(plan, ctx);
  out('Summary:');
  for (const result of results) out(`  ${result.status.padEnd(7)} ${result.label}`);
  return results.some((result) => result.status === 'failed') ? 1 : 0;
}

// Returns the process exit code: 0 success, 1 failure, 2 usage error.
export async function main(argv, ctx = defaultContext()) {
  const out = (line) => ctx.stdout.write(`${line}\n`);
  try {
    const { values, positionals } = parse(argv);
    const [command, ...rest] = positionals;
    if (values.help) {
      out(HELP.trimEnd());
      return 0;
    }
    if (values.version) {
      if (command) throw new UsageError(`--version cannot be used with "${command}"`);
      for (const flag of ['host', 'dry-run', 'yes']) {
        if (values[flag] !== undefined) throw new UsageError(`--${flag} cannot be used with --version`);
      }
      out(VERSION);
      return 0;
    }
    if (!command) {
      for (const flag of ['host', 'dry-run', 'yes']) {
        if (values[flag] !== undefined) throw new UsageError(`--${flag} requires the install command`);
      }
      out(HELP.trimEnd());
      return 0;
    }
    if (rest.length > 0) throw new UsageError(`unexpected argument "${rest[0]}"`);
    if (command === 'status' || command === 'detect') {
      for (const flag of ['host', 'dry-run', 'yes']) {
        if (values[flag] !== undefined) throw new UsageError(`--${flag} is only valid with install`);
      }
      return await status(ctx, out);
    }
    if (command === 'install') return await install(values, ctx, out);
    throw new UsageError(`unknown command "${command}"`);
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.stderr.write(`memostem: ${error.message}\nRun memostem --help for usage.\n`);
      return 2;
    }
    ctx.stderr.write(`memostem: ${error.message}\n`);
    return 1;
  }
}
