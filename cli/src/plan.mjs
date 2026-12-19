import {
  ANTIGRAVITY_PLUGIN_URL,
  CODEX_SCOPES,
  DSH_CREDENTIAL,
  DSH_PACKAGE,
  DSH_PROFILE,
  MARKETPLACE_REPO,
  MCP_URL,
  PLUGIN_SELECTOR,
  REPO_URL,
  SERVER_NAME,
  SETTINGS_URL,
  cursorDeepLink,
} from './constants.mjs';
import { hostById } from './hosts.mjs';
import { opencodeHasServer, planMcpServersMerge, readTextIfExists, skillTargetState } from './config-files.mjs';

const run = (command, args, extra = {}) => ({ kind: 'run', command, args, ...extra });
const note = (text) => ({ kind: 'note', text });

export function cursorConfigPath(ctx) {
  return ctx.path.join(ctx.homedir, '.cursor', 'mcp.json');
}

export function opencodeConfigDir(ctx) {
  return ctx.path.join(ctx.env.XDG_CONFIG_HOME || ctx.path.join(ctx.homedir, '.config'), 'opencode');
}

async function opencodeServerState(ctx) {
  const directory = opencodeConfigDir(ctx);
  let unreadable = false;
  for (const name of ['opencode.json', 'opencode.jsonc']) {
    const file = ctx.path.join(directory, name);
    const found = opencodeHasServer(await readTextIfExists(file, ctx));
    if (found === true) return { configured: true, file };
    if (found === null) unreadable = true;
  }
  return { configured: false, unreadable };
}

const builders = {
  claude: async () => [
    run('claude', ['plugin', 'marketplace', 'add', MARKETPLACE_REPO], {
      optional: true,
      hint: 'If the memostem marketplace is already added, this step can fail harmlessly.',
    }),
    run('claude', ['plugin', 'install', PLUGIN_SELECTOR]),
    note('In Claude Code, run /reload-plugins, then /mcp to complete MemoStem OAuth.'),
  ],
  codex: async () => [
    run('codex', ['plugin', 'marketplace', 'add', MARKETPLACE_REPO, '--ref', 'main'], {
      optional: true,
      hint: 'If the memostem marketplace is already added, this step can fail harmlessly.',
    }),
    run('codex', ['plugin', 'add', PLUGIN_SELECTOR]),
    run('codex', ['mcp', 'login', SERVER_NAME, '--scopes', CODEX_SCOPES.join(',')], {
      hint: 'Complete sign-in and consent on the OAuth page Codex opens.',
    }),
    note('Start a new Codex task so the installed plugin loads.'),
  ],
  antigravity: async () => [
    run('agy', ['plugin', 'install', ANTIGRAVITY_PLUGIN_URL]),
    note('In Antigravity, open /plugin, expand memostem under Installed, and choose Sign in if prompted.'),
  ],
  gemini: async () => [
    run('gemini', ['extensions', 'install', REPO_URL], {
      hint: 'If MemoStem is already installed, update it with: gemini extensions update memostem',
    }),
    note('Gemini CLI starts MemoStem OAuth the first time a MemoStem tool needs your account.'),
  ],
  cursor: async (ctx) => {
    const file = cursorConfigPath(ctx);
    const preview = planMcpServersMerge(await readTextIfExists(file, ctx));
    return [
      { kind: 'merge-mcp-json', file, preview },
      note(`One-click install for Cursor: ${cursorDeepLink()}`),
      note('Skill: the memostem skill ships in the Cursor-format plugin (plugins/hosts/cursor in '
        + `${REPO_URL}). Until MemoStem is listed in the Cursor and xAI plugin marketplaces, copy its `
        + 'skills/memostem folder to ~/.cursor/skills/memostem.'),
      note('Open Cursor Settings > MCP and sign in to memostem when prompted.'),
    ];
  },
  opencode: async (ctx) => {
    const state = await opencodeServerState(ctx);
    const dest = ctx.path.join(opencodeConfigDir(ctx), 'skills', 'memostem');
    const steps = state.configured
      ? [note(`The memostem MCP server is already configured in ${state.file}; left unchanged.`)]
      : [run('opencode', ['mcp', 'add', SERVER_NAME, '--url', MCP_URL, '--global'])];
    steps.push(
      { kind: 'install-skill', source: ctx.skillSource, dest, preview: await skillTargetState(dest, ctx) },
      note('Then run: opencode mcp auth memostem'),
    );
    return steps;
  },
  dsh: async () => [
    run('dsh', ['plugin', '--profile', DSH_PROFILE, 'add', DSH_PACKAGE]),
    note(`dsh has no OAuth flow. Create a MemoStem MCP token at ${SETTINGS_URL} `
      + '(AI connections > Developer advanced settings) and store it yourself as the dsh credential '
      + `${DSH_CREDENTIAL}. This installer never asks for, reads, or prints tokens.`),
  ],
};

export async function buildPlan(hostIds, ctx) {
  const plan = [];
  for (const id of hostIds) {
    const host = hostById(id);
    plan.push({ id, label: host.label, steps: await builders[id](ctx) });
  }
  return plan;
}

export function formatCommand(command, args) {
  return [command, ...args].map((part) => (/^[\w@%+=:,./-]+$/u.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`)).join(' ');
}

const mergeDescriptions = {
  create: (file) => `create ${file} with the memostem remote MCP server`,
  add: (file) => `add mcpServers.memostem to ${file} (other entries are kept)`,
  unchanged: (file) => `${file} already has the memostem server; left unchanged`,
  conflict: (file) => `${file} has a different memostem entry; left unchanged`,
  invalid: (file, preview) => `${file} cannot be updated because ${preview.reason}; left unchanged`,
};

const skillDescriptions = {
  install: (dest) => `install the memostem skill to ${dest}`,
  update: (dest) => `update the memostem skill in ${dest}`,
  conflict: (dest) => `${dest} exists but is not the MemoStem skill; left unchanged`,
};

export function describeStep(step) {
  switch (step.kind) {
    case 'run': return `$ ${formatCommand(step.command, step.args)}${step.optional ? '   (may already be done)' : ''}`;
    case 'merge-mcp-json': return `* ${mergeDescriptions[step.preview.status](step.file, step.preview)}`;
    case 'install-skill': return `* ${skillDescriptions[step.preview](step.dest)}`;
    case 'note': return `- ${step.text}`;
    default: throw new Error(`unknown step kind ${step.kind}`);
  }
}

export function formatPlan(plan) {
  const lines = [];
  for (const host of plan) {
    lines.push(`${host.label} [${host.id}]`);
    for (const step of host.steps) lines.push(`  ${describeStep(step)}`);
  }
  return lines;
}
