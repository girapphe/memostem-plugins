import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkMcpDiscovery, checkToolNameDrift, readDiscoveryResponse } from './check-mcp-discovery.mjs';
import { assertPortalManifest, assertPortalStage, stagePortalPackage } from './lib/portal-package.mjs';
import { findSkillDrift, skillCopies, syncSkillCopies } from './lib/skill-copies.mjs';
import { cliVersionFollowsRelease, nextCliVersion } from './lib/versions.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('selected private-note AI organization stays consent-first in every public skill copy', async () => {
  const copies = ['plugins/memostem/skills', ...skillCopies];
  for (const copy of copies) {
    const skill = await readFile(path.join(root, copy, 'memostem/SKILL.md'), 'utf8');
    const capture = await readFile(path.join(root, copy, 'memostem/references/capture-workflows.md'), 'utf8');
    assert.match(skill, /Organize one selected private note with AI/u, copy);
    assert.match(skill, /MCP returns recommendations only/u, copy);
    assert.match(skill, /`knowledge:drafts:create` does not authorize editing an existing note/u, copy);
    assert.match(capture, /Suggest an optional title, up to 12 tags, and up to 3 related topic ideas using\s+only the supplied note/u, copy);
    assert.match(capture, /not consent to change the note/u, copy);
    assert.match(capture, /Never call\s+`save_private_note` or another MCP write tool/u, copy);
    assert.match(capture, /authenticated first-party MemoStem note review/u, copy);
    assert.match(capture, /offers undo on that same note/u, copy);
  }
});

async function copyRepository(t, label) {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), `memostem-${label}-`));
  t.after(() => rm(temporaryRoot, { recursive: true, force: true }));
  await cp(root, temporaryRoot, { recursive: true, filter: (source) => !['.git', 'node_modules', 'dist'].includes(path.basename(source)) });
  return temporaryRoot;
}

function runValidation(cwd) {
  return spawnSync(process.execPath, ['scripts/validate.mjs'], { cwd, encoding: 'utf8' });
}

test('current public package passes the complete validator', () => {
  const result = runValidation(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /public plugin boundary and manifests are valid/u);
});

test('all distributed retrieval guides preserve the bounded text and web browse fallback', async () => {
  const paths = ['plugins/memostem/skills', ...skillCopies]
    .map((copy) => `${copy}/memostem/references/retrieval-workflows.md`);
  const guides = await Promise.all(paths.map((file) => readFile(path.join(root, file), 'utf8')));
  assert.equal(new Set(guides).size, 1, 'all host packages must ship the same retrieval workflow');
  for (const phrase of [
    '`browse_memostem_cards` only if it appears in the connected server\'s live',
    'call the app-only `search_card_browser`',
    'same choice flow in chat',
    '**My Knowledge** on the MemoStem website',
    '`get_knowledge_context` for only the exact selected result',
    'language. If they want to browse more',
  ]) assert.ok(guides[0].includes(phrase), `retrieval workflow is missing: ${phrase}`);
  assert.doesNotMatch(guides[0], /https?:\/\//u, 'the directory refuses web addresses added to skill text');
});

test('Claude plugin rejects automatic and manifest-declared hooks', async (t) => {
  for (const kind of ['automatic', 'inline', 'custom path']) {
    await t.test(kind, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'claude-hooks');
      const pluginRoot = path.join(temporaryRoot, 'plugins/memostem');
      const manifestPath = path.join(pluginRoot, '.claude-plugin/plugin.json');
      if (kind === 'automatic') {
        await mkdir(path.join(pluginRoot, 'hooks'));
        await writeFile(path.join(pluginRoot, 'hooks/hooks.json'), '{"hooks":{}}\n');
      } else {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        manifest.hooks = kind === 'inline' ? { SessionStart: [] } : './custom-hooks.json';
        await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      }
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Claude (plugin must not contain a hooks directory|manifest must not declare hooks)/u);
    });
  }
});

test('Claude plugin folder rejects images, fonts and an icon field', async (t) => {
  for (const file of ['.claude-plugin/icon.png', 'assets/logo-mark.png', 'assets/logo.svg', 'assets/font.woff2']) {
    await t.test(file, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'claude-images');
      const target = path.join(temporaryRoot, 'plugins/memostem', file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, 'x');
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /is not an allowed Claude directory file type/u);
    });
  }
  await t.test('icon field', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'claude-icon');
    const manifestPath = path.join(temporaryRoot, 'plugins/memostem/.claude-plugin/plugin.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    manifest.icon = '.claude-plugin/icon.png';
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Claude manifest must not declare an icon file/u);
  });
});

test('public validation rejects maintenance skills and unknown skills', async (t) => {
  const temporaryRoot = await copyRepository(t, 'public-boundary');
  for (const skill of ['memostem-card-hygiene', 'memostem-db-sync', 'memostem-knowledge-graph', 'memostem-protected-release', 'memostem-validation', 'future-developer-workflow']) {
    const forbiddenDirectory = path.join(temporaryRoot, 'plugins', 'memostem', 'skills', skill);
    await mkdir(forbiddenDirectory);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1, `validation must reject ${skill}`);
    assert.match(result.stderr, /public plugin may contain only memostem/u);
    await rm(forbiddenDirectory, { recursive: true });
  }
});

test('public validation rejects compatibility contract drift', async (t) => {
  const mutations = [
    ['missing MCP Apps contract', (contract) => { delete contract.mcp_apps; }],
    ['UI resource drift', (contract) => { contract.mcp_apps.resource_uri = 'ui://memostem/missing.html'; }],
    ['UI MIME drift', (contract) => { contract.mcp_apps.mime_type = 'text/html'; }],
    ['review tool drift', (contract) => { contract.mcp_apps.review_tool = 'create_card_drafts'; }],
    ['UI action drift', (contract) => { contract.mcp_apps.create_tool = 'create_card_drafts'; }],
    ['missing text fallback', (contract) => { delete contract.mcp_apps.fallback; }],
    ['missing app selection contract', (contract) => { delete contract.mcp_app_selection; }],
    ['confirm tool drift', (contract) => { contract.mcp_app_selection.confirm_tool = 'create_knowledge_bundle_drafts'; }],
    ['confirm tool visible to model', (contract) => { contract.mcp_app_selection.visibility.push('model'); }],
    ['confirm tool listed for the model', (contract) => { contract.required_tools.push('confirm_knowledge_bundle_selection'); }],
    ['confirm result drift', (contract) => { contract.mcp_app_selection.result_statuses = ['pending']; }],
    ['missing confirm destinations', (contract) => { contract.mcp_app_selection.result_fields = contract.mcp_app_selection.result_fields.filter((field) => field !== 'destinations'); }],
    ['receipt tool visible to model', (contract) => { contract.mcp_save_receipt.visibility.push('model'); }],
    ['receipt tool listed for the model', (contract) => { contract.required_tools.push('change_memostem_saved_card'); }],
    ['receipt resource drift', (contract) => { contract.mcp_save_receipt.resource_uri = 'ui://memostem/save-receipt-v2.html'; }],
    ['receipt required input drift', (contract) => { contract.mcp_save_receipt.input_fields.pop(); }],
    ['anonymous discovery scope drift', (contract) => { contract.anonymous_tools_scope = 'complete_inventory'; }],
    ['endpoint drift', (contract) => { contract.endpoint = 'https://example.com/api/mcp'; }],
    ['tool drift', (contract) => { contract.required_tools.pop(); }],
    ['fixture drift', (contract) => { contract.fixtures.create_knowledge_bundle_drafts = 'missing.json'; }],
  ];
  for (const [name, mutate] of mutations) {
    await t.test(name, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, `compatibility-${name.replaceAll(' ', '-')}`);
      const contractPath = path.join(temporaryRoot, 'contracts', 'mcp-compatibility.json');
      const contract = JSON.parse(await readFile(contractPath, 'utf8'));
      mutate(contract);
      await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`);
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, `validation must reject ${name}`);
    });
  }
});

test('public validation rejects unconfirmed save instructions in the capture guide', async (t) => {
  const temporaryRoot = await copyRepository(t, 'unconfirmed-destination');
  const guidePath = path.join(temporaryRoot, 'plugins/memostem/skills/memostem/references/capture-workflows.md');
  const guide = await readFile(guidePath, 'utf8');
  for (const instruction of [
    'If no picker result appears, tell the person the selected cards are in My Knowledge.',
    'Even without a confirmed result, tell the user the cards were saved to My Knowledge.',
  ]) {
    await writeFile(guidePath, `${guide}\n${instruction}\n`);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1, instruction);
    assert.match(result.stderr, /capture guide must not instruct models to claim My Knowledge without confirmation/u);
  }
  await writeFile(guidePath, `${guide}\nIf no picker result appears, tell the person to check the picker’s save result.\n`);
  // Keep the host skills copies in sync, as a real edit to the authoring
  // source would be mirrored there and guarded by the drift check.
  for (const copy of skillCopies) {
    await writeFile(
      path.join(temporaryRoot, copy, 'memostem/references/capture-workflows.md'),
      `${guide}\nIf no picker result appears, tell the person to check the picker’s save result.\n`,
    );
  }
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 0, result.stderr);
});

test('discovery accepts the legacy picker and rejects a partial direct-save rollout', async () => {
  const contract = JSON.parse(await readFile(path.join(root, 'contracts/mcp-compatibility.json'), 'utf8'));
  const tools = contract.anonymous_tools.map((name) => ({ name }));
  const resources = [{
    uri: 'ui://memostem/knowledge-candidate-picker.html',
    mimeType: 'text/html;profile=mcp-app',
  }];
  async function call(method) {
    return method === 'tools/list' ? { tools } : { resources };
  }
  assert.equal(await checkMcpDiscovery(contract, call), 'legacy');
  resources.push({ uri: 'ui://memostem/save-receipt.html', mimeType: 'text/html;profile=mcp-app' });
  await assert.rejects(checkMcpDiscovery(contract, call), /legacy Inbox-only discovery must omit the receipt resource/u);
});

test('authenticated legacy discovery requires both captured picker tool bindings', async () => {
  const contract = JSON.parse(await readFile(path.join(root, 'contracts/mcp-compatibility.json'), 'utf8'));
  const { read_only: readOnly, draft_write: draftWrite } = JSON.parse(await readFile(
    new URL('./fixtures/legacy-authenticated-discovery.json', import.meta.url), 'utf8',
  ));
  const check = (response) => checkMcpDiscovery(
    contract,
    async (method) => method === 'tools/list' ? { tools: response.tools } : { resources: response.resources },
    { authenticated: true },
  );
  await assert.rejects(check(readOnly), /authenticated picker review must bind the picker resource/u);
  assert.equal(await check(draftWrite), 'legacy');

  const withoutCreate = draftWrite.tools.filter(({ name }) => name !== 'create_knowledge_bundle_drafts');
  await assert.rejects(check({ ...draftWrite, tools: withoutCreate }), /authenticated picker creation must be app-visible/u);

  const review = draftWrite.tools.find(({ name }) => name === 'review_knowledge_bundle_candidates');
  review._meta.ui.visibility = ['app'];
  await assert.rejects(check(draftWrite), /authenticated picker review must be model-visible/u);
});

test('versioned discovery requires app-only confirmation even with the legacy picker alias', async () => {
  const contract = JSON.parse(await readFile(path.join(root, 'contracts/mcp-compatibility.json'), 'utf8'));
  const tools = contract.anonymous_tools.map((name) => ({ name }));
  const resources = [contract.mcp_apps.resource_uri, 'ui://memostem/knowledge-candidate-picker.html']
    .map((uri) => ({ uri, mimeType: contract.mcp_apps.mime_type }));
  const call = async (method) => method === 'tools/list' ? { tools } : { resources };
  await assert.rejects(checkMcpDiscovery(contract, call), /picker confirmation visibility/u);
});

test('current discovery lists only the picker and reads every cached app URI', async () => {
  const contract = JSON.parse(await readFile(path.join(root, 'contracts/mcp-compatibility.json'), 'utf8'));
  const { mcp_apps: picker, mcp_app_selection: selection, mcp_save_receipt: receipt } = contract;
  const pickerUi = (visibility) => ({ ui: { resourceUri: picker.resource_uri, visibility }, securitySchemes: [{ type: 'oauth2', scopes: ['knowledge:drafts:create'] }] });
  const schema = (types, extra = {}) => ({ type: 'object', properties: Object.fromEntries(Object.entries(types).map(([name, type]) => [name, { type, ...extra[name] }])), required: Object.keys(types) });
  const tools = [
    ...contract.anonymous_tools.map((name) => ({ name })),
    {
      name: selection.confirm_tool,
      _meta: pickerUi(['app']),
      outputSchema: {
        ...schema(Object.fromEntries(selection.result_fields.map((field) => [field, 'string'])), { status: { enum: selection.result_statuses } }),
        required: selection.result_fields.filter((field) => field !== 'duplicate_count'),
      },
    },
    {
      name: receipt.change_tool,
      _meta: pickerUi(['app']),
      inputSchema: schema({ batch_id: 'string', item_id: 'string', version: 'integer', action: 'string', receipt_token: 'string' }, { action: { enum: receipt.actions } }),
      outputSchema: schema({ id: 'string', title: 'string', version: 'integer', deleted: 'boolean' }),
    },
  ];
  const resources = [{ uri: picker.resource_uri, mimeType: picker.mime_type }];
  const unreadable = new Set();
  const reads = [];
  const call = async (method, params) => {
    if (method === 'tools/list') return { tools };
    if (method === 'resources/list') return { resources };
    reads.push(params.uri);
    return { contents: unreadable.has(params.uri) ? [] : [{ uri: params.uri, mimeType: picker.mime_type }] };
  };
  assert.equal(await checkMcpDiscovery(contract, call), 'current');
  assert.deepEqual(reads.sort(), [
    'ui://memostem/knowledge-candidate-picker-v2.html',
    'ui://memostem/knowledge-candidate-picker.html',
    'ui://memostem/save-receipt-v2.html',
    'ui://memostem/save-receipt.html',
  ]);
  unreadable.add('ui://memostem/save-receipt-v2.html');
  await assert.rejects(checkMcpDiscovery(contract, call), /cached app URI ui:\/\/memostem\/save-receipt-v2\.html must stay readable/u);
  unreadable.clear();
  tools.at(-1)._meta.ui.resourceUri = 'ui://memostem/save-receipt-v2.html';
  await assert.rejects(checkMcpDiscovery(contract, call), /receipt action resource/u);
});

test('public validation rejects release version drift', async (t) => {
  const temporaryRoot = await copyRepository(t, 'version-drift');
  const registryPath = path.join(temporaryRoot, 'server.json');
  const registry = JSON.parse(await readFile(registryPath, 'utf8'));
  registry.version = '9.9.9';
  await writeFile(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /9\.9\.9/u);
});

test('public validation rejects weakened consent instructions', async (t) => {
  const temporaryRoot = await copyRepository(t, 'consent-contract');
  const skillPath = path.join(temporaryRoot, 'plugins', 'memostem', 'skills', 'memostem', 'SKILL.md');
  const skill = await readFile(skillPath, 'utf8');
  await writeFile(skillPath, skill.replace('The offer itself is not consent.', 'The offer starts capture.'));
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /offer itself is not consent/u);
});

test('public validation rejects private application paths and credential-shaped values', async (t) => {
  await t.test('private path', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'private-path');
    await mkdir(path.join(temporaryRoot, 'apps', 'web'), { recursive: true });
    await writeFile(path.join(temporaryRoot, 'apps', 'web', 'route.ts'), 'export const privateRoute = true;\n');
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /private application path is not allowed/u);
  });
  await t.test('credential-shaped value', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'secret-pattern');
    const credentialName = ['OPENAI', 'API', 'KEY'].join('_');
    await writeFile(path.join(temporaryRoot, 'leaked.env'), `${credentialName}=not-a-real-key\n`);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /possible secret/u);
  });
});

test('public validation rejects symlinks from the distributable tree', async (t) => {
  const temporaryRoot = await copyRepository(t, 'symlink');
  await symlink(path.join(temporaryRoot, 'README.md'), path.join(temporaryRoot, 'plugins', 'memostem', 'README-link.md'));
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symlinks are not allowed/u);
});

test('public validation rejects loss of retrieval permission or read-only boundary', async (t) => {
  for (const phrase of ['knowledge:context:read', 'must not create drafts']) {
    await t.test(phrase, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'retrieval-contract');
      const skillPath = path.join(temporaryRoot, 'plugins/memostem/skills/memostem/SKILL.md');
      const skill = await readFile(skillPath, 'utf8');
      await writeFile(skillPath, skill.replaceAll(phrase, 'removed-boundary'));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /capture skill must describe/u);
    });
  }
});

test('native adapter retains http transport', async (t) => {
  const temporaryRoot = await copyRepository(t, 'native-transport');
  const filename = path.join(temporaryRoot, 'plugins/memostem/.claude-plugin/plugin.json');
  const config = JSON.parse(await readFile(filename, 'utf8'));
  config.mcpServers.memostem.type = 'streamable-http';
  await writeFile(filename, JSON.stringify(config));
  assert.equal(runValidation(temporaryRoot).status, 1);
});

test('plugin package rejects external symlink and embedded credentials', async (t) => {
  await t.test('external symlink', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'portable-link');
    await symlink(root, path.join(temporaryRoot, 'plugins/memostem/external'));
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /symlinks are not allowed/u);
  });
  await t.test('credential in shared skill reference', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'portable-secret');
    const name = ['OPENAI', 'API', 'KEY'].join('_');
    await writeFile(path.join(temporaryRoot, 'plugins/memostem/skills/memostem/references/leak.txt'), `${name}=example-only`);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /possible secret/u);
  });
});

const packageVersion = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;

async function stagePortal(t, options) {
  const stage = await mkdtemp(path.join(os.tmpdir(), 'memostem-portal-test-'));
  t.after(() => rm(stage, { recursive: true, force: true }));
  await stagePortalPackage(root, stage, options);
  return stage;
}

test('portal package stages exactly the memostem skill, assets and manifest', async (t) => {
  const stage = await stagePortal(t);
  const files = await assertPortalStage(root, stage, packageVersion);
  assert.ok(files.includes('plugin.json'));
  assert.ok(files.includes('skills/memostem/SKILL.md'));
  assert.equal(files.includes('mcp.json'), false);
  assert.equal(files.includes('.mcp.json'), false);
  const manifest = JSON.parse(await readFile(path.join(stage, 'plugin.json'), 'utf8'));
  assert.equal('apps' in manifest.extensions['com.openai'], false);
  assert.equal(manifest.extensions['com.openai'].interface.displayName, 'MemoStem');
  assert.equal(manifest.extensions['com.openai'].interface.supportURL, 'https://www.memostem.com/support');
});

test('portal package takes an existing listing name without changing the source manifest', async (t) => {
  const name = 'app-0123456789abcdef';
  const stage = await stagePortal(t, { name });
  await assertPortalStage(root, stage, packageVersion, { name });
  assert.equal(JSON.parse(await readFile(path.join(stage, 'plugin.json'), 'utf8')).name, name);
  await assert.rejects(assertPortalStage(root, stage, packageVersion), /portal manifest/u);
  await assert.rejects(stagePortal(t, { name: 'Bad Name' }), /invalid portal plugin name/u);
  const source = JSON.parse(await readFile(path.join(root, 'plugins/hosts/codex/.codex-plugin/plugin.json'), 'utf8'));
  assert.equal(source.name, 'memostem');
});

test('portal package can ship the generated MCP declaration and never local state', async (t) => {
  const stage = await stagePortal(t, { withMcpJson: true });
  const files = await assertPortalStage(root, stage, packageVersion, { withMcpJson: true });
  assert.ok(files.includes('mcp.json'));
  assert.equal(files.some((file) => file.split('/').includes('.omc')), false);
  const mcp = JSON.parse(await readFile(path.join(stage, 'mcp.json'), 'utf8'));
  assert.deepEqual(mcp.mcpServers, {
    memostem: { type: 'streamable-http', url: 'https://www.memostem.com/api/mcp' },
  });
  await assert.rejects(assertPortalStage(root, stage, packageVersion), /allowed entries/u);
});

test('portal package rejects forbidden entries, extra skills and skill drift', async (t) => {
  const forbidden = [
    ['hooks', async (stage) => { await mkdir(path.join(stage, 'hooks')); await writeFile(path.join(stage, 'hooks/hooks.json'), '{}'); }],
    ['.app.json', async (stage) => writeFile(path.join(stage, '.app.json'), '{}')],
    ['.claude-plugin', async (stage) => { await mkdir(path.join(stage, '.claude-plugin')); await writeFile(path.join(stage, '.claude-plugin/plugin.json'), '{}'); }],
    ['.codex-plugin', async (stage) => { await mkdir(path.join(stage, '.codex-plugin')); await writeFile(path.join(stage, '.codex-plugin/plugin.json'), '{}'); }],
    ['.mcp.json', async (stage) => writeFile(path.join(stage, '.mcp.json'), '{}')],
    ['mcp.json', async (stage) => writeFile(path.join(stage, 'mcp.json'), '{}')],
    ['hooks nested in a skill', async (stage) => { await mkdir(path.join(stage, 'skills/memostem/hooks')); await writeFile(path.join(stage, 'skills/memostem/hooks/a.json'), '{}'); }],
  ];
  for (const [name, mutate] of forbidden) {
    await t.test(name, async (subtest) => {
      const stage = await stagePortal(subtest);
      await mutate(stage);
      await assert.rejects(assertPortalStage(root, stage, packageVersion));
    });
  }
  await t.test('second skill', async (subtest) => {
    const stage = await stagePortal(subtest);
    await mkdir(path.join(stage, 'skills/other'));
    await assert.rejects(assertPortalStage(root, stage, packageVersion), /exactly one skill/u);
  });
  await t.test('skill byte drift', async (subtest) => {
    const stage = await stagePortal(subtest);
    const skill = path.join(stage, 'skills/memostem/SKILL.md');
    await writeFile(skill, `${await readFile(skill, 'utf8')}\n`);
    await assert.rejects(assertPortalStage(root, stage, packageVersion), /portal skill drift/u);
  });
  await t.test('symlink', async (subtest) => {
    const stage = await stagePortal(subtest);
    await symlink(path.join(root, 'README.md'), path.join(stage, 'assets/link.md'));
    await assert.rejects(assertPortalStage(root, stage, packageVersion), /symlinks are not allowed/u);
  });
});

test('portal manifest rejects version drift, apps, secrets and headers', async (t) => {
  const cases = [
    ['version drift', (m) => { m.version = '9.9.9'; }, /version must equal/u],
    ['apps reference', (m) => { m.extensions['com.openai'].apps = './.app.json'; }, /no apps/u],
    ['clientSecret', (m) => { m.clientSecret = 'x'; }, /clientSecret/u],
    ['test_credentials', (m) => { m.test_credentials = {}; }, /test_credentials/u],
    ['reviewer_instructions', (m) => { m.extensions['com.openai'].reviewer_instructions = 'x'; }, /reviewer_instructions/u],
    ['headers', (m) => { m.mcpServers = { memostem: { headers: { Authorization: 'x' } } }; }, /headers/u],
  ];
  for (const [name, mutate, message] of cases) {
    await t.test(name, async (subtest) => {
      const stage = await stagePortal(subtest);
      const file = path.join(stage, 'plugin.json');
      const manifest = JSON.parse(await readFile(file, 'utf8'));
      mutate(manifest);
      assert.throws(() => assertPortalManifest(manifest, packageVersion), message);
      await writeFile(file, JSON.stringify(manifest));
      await assert.rejects(assertPortalStage(root, stage, packageVersion));
    });
  }
});

test('portal packager refuses a dirty tree', async (t) => {
  const temporaryRoot = await copyRepository(t, 'portal-dirty');
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init']]) {
    assert.equal(spawnSync('git', args, { cwd: temporaryRoot }).status, 0);
  }
  await writeFile(path.join(temporaryRoot, 'untracked.txt'), 'dirty\n');
  const result = spawnSync(process.execPath, ['scripts/package-portal.mjs'], { cwd: temporaryRoot, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /working tree must be clean/u);
});

test('portal packager builds a deterministic ZIP from a clean tree', async (t) => {
  const temporaryRoot = await copyRepository(t, 'portal-build');
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init']]) {
    assert.equal(spawnSync('git', args, { cwd: temporaryRoot }).status, 0);
  }
  const build = () => spawnSync(process.execPath, ['scripts/package-portal.mjs'], { cwd: temporaryRoot, encoding: 'utf8' });
  const first = build();
  assert.equal(first.status, 0, first.stderr);
  const sha = first.stdout.match(/SHA-256: ([0-9a-f]{64})/u)?.[1];
  assert.ok(sha, first.stdout);
  assert.match(first.stdout, /dist\/memostem-\d+\.\d+\.\d+-[0-9a-f]{7}\.zip/u);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.match(build().stdout, new RegExp(sha, 'u'), 'same commit must give the same SHA-256');
});

test('Gemini extension manifest rejects version, endpoint, header and transport drift', async (t) => {
  const cases = [
    ['version', (m) => { m.version = '9.9.9'; }],
    ['endpoint', (m) => { m.mcpServers.memostem.httpUrl = 'https://example.com/mcp'; }],
    ['SSE transport', (m) => { m.mcpServers.memostem.url = m.mcpServers.memostem.httpUrl; delete m.mcpServers.memostem.httpUrl; }],
    ['credential header', (m) => { m.mcpServers.memostem.headers = { Authorization: 'Bearer example-only' }; }],
  ];
  for (const [name, mutate] of cases) {
    await t.test(name, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'gemini-extension');
      const file = path.join(temporaryRoot, 'gemini-extension.json');
      const manifest = JSON.parse(await readFile(file, 'utf8'));
      mutate(manifest);
      await writeFile(file, JSON.stringify(manifest));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, /Gemini extension manifest/u);
    });
  }
});

test('Cursor plugin manifests reject version, source, hooks and MCP drift', async (t) => {
  const cases = [
    ['version', 'plugins/hosts/cursor/.cursor-plugin/plugin.json', (m) => { m.version = '9.9.9'; }, /Cursor manifest version/u],
    ['hooks', 'plugins/hosts/cursor/.cursor-plugin/plugin.json', (m) => { m.hooks = './hooks.json'; }, /Cursor manifest must not declare hooks/u],
    ['mcpServers', 'plugins/hosts/cursor/.cursor-plugin/plugin.json', (m) => { m.mcpServers = './other.json'; }, /inline/u],
    ['marketplace source', '.cursor-plugin/marketplace.json', (m) => { m.plugins[0].source = 'plugins/other'; }, /Cursor marketplace entry/u],
  ];
  for (const [name, file, mutate, expected] of cases) {
    await t.test(name, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'cursor-plugin');
      const target = path.join(temporaryRoot, file);
      const manifest = JSON.parse(await readFile(target, 'utf8'));
      mutate(manifest);
      await writeFile(target, JSON.stringify(manifest));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, expected);
    });
  }
});

test('public files may publish only the shared support address', async (t) => {
  const personal = ['someone', 'girapphe.com'].join('@');
  const temporaryRoot = await copyRepository(t, 'contact');
  await writeFile(path.join(temporaryRoot, 'docs/contact.md'), `Email ${personal}\n`);
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /only support@girapphe\.com may be published/u);
});

test('connection guide access table must stay in sync with the contract', async (t) => {
  await t.test('missing tool row', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'tool-table');
    const file = path.join(temporaryRoot, 'docs/mcp.md');
    const guide = await readFile(file, 'utf8');
    await writeFile(file, guide.replace(/^\| `suggest_knowledge_context` \|.*\n/mu, ''));
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /access table must list suggest_knowledge_context/u);
  });
  await t.test('extra stale tool row', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'tool-table-extra');
    const file = path.join(temporaryRoot, 'docs/mcp.md');
    const guide = await readFile(file, 'utf8');
    await writeFile(file, guide.replace(
      '| `search_card_browser` |',
      '| `removed_legacy_tool` | Signed in | Read | Stale row. |\n| `search_card_browser` |',
    ));
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must not list tools absent from the contract/u);
  });
  await t.test('availability group drift', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'tool-table-availability');
    const file = path.join(temporaryRoot, 'docs/mcp.md');
    const guide = await readFile(file, 'utf8');
    await writeFile(file, guide.replace(
      '| `search_knowledge` | Signed in |',
      '| `search_knowledge` | Signed out |',
    ));
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /search_knowledge must be signed-in only in the access table/u);
  });
});

test('every manifest must carry the release version', async (t) => {
  const cases = [
    ['server.json', (m) => { m.version = '9.9.9'; }],
    ['gemini-extension.json', (m) => { m.version = '9.9.9'; }],
    ['.claude-plugin/marketplace.json', (m) => { m.plugins[0].version = '9.9.9'; }],
    ['plugins/memostem/.claude-plugin/plugin.json', (m) => { m.version = '9.9.9'; }],
  ];
  for (const [file, mutate] of cases) {
    await t.test(file, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'version-drift');
      const target = path.join(temporaryRoot, file);
      const manifest = JSON.parse(await readFile(target, 'utf8'));
      mutate(manifest);
      await writeFile(target, JSON.stringify(manifest));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, file);
      assert.match(result.stderr, /release version|9\.9\.9|actual/u);
    });
  }
});

test('GEMINI.md must exist and keep the consent and destination rules', async (t) => {
  const temporaryRoot = await copyRepository(t, 'gemini-context');
  const target = path.join(temporaryRoot, 'GEMINI.md');
  const original = await readFile(target, 'utf8');
  await writeFile(target, original.replace(/Inbox/gu, 'queue'));
  let result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GEMINI\.md must state: other saves go to Inbox/u);
  await rm(target);
  result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GEMINI\.md|ENOENT/u);
});

test('Claude marketplace entry keeps category, tags and homepage', async (t) => {
  const temporaryRoot = await copyRepository(t, 'claude-marketplace-fields');
  const target = path.join(temporaryRoot, '.claude-plugin/marketplace.json');
  const manifest = JSON.parse(await readFile(target, 'utf8'));
  delete manifest.plugins[0].category;
  await writeFile(target, JSON.stringify(manifest));
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
});

test('every host skills copy is guarded against drift and can be resynced', async (t) => {
  for (const copy of skillCopies) {
    await t.test(copy, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'skill-drift');
      const file = path.join(temporaryRoot, copy, 'memostem', 'SKILL.md');
      await writeFile(file, `${await readFile(file, 'utf8')}\nDrift.\n`);
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /skills drift from plugins\/memostem\/skills/u);
      assert.ok((await findSkillDrift(temporaryRoot)).some((problem) => problem.includes(copy)));
      await syncSkillCopies(temporaryRoot);
      assert.deepEqual(await findSkillDrift(temporaryRoot), []);
      assert.equal(runValidation(temporaryRoot).status, 0);
    });
  }
});

test('Antigravity plugin rejects unknown fields, extra files and MCP drift', async (t) => {
  const manifestPath = 'plugins/hosts/antigravity/.antigravity-plugin/plugin.json';
  const cases = [
    ['version', manifestPath, (m) => { m.version = '9.9.9'; }, /9\.9\.9/u],
    ['unknown field', manifestPath, (m) => { m.skills = './other/'; }, /documented native fields/u],
    ['hooks', manifestPath, (m) => { m.hooks = './hooks.json'; }, /documented native fields/u],
    ['remote logo', manifestPath, (m) => { m.logo = 'https://example.test/logo.png'; }, /relative path inside the plugin/u],
    ['prompt drift', manifestPath, (m) => { m.suggestedPrompts = ['Other']; }, /suggested prompts/u],
    ['MCP headers', 'plugins/hosts/antigravity/mcp_config.json', (m) => { m.mcpServers.memostem.headers = { Authorization: 'Bearer x' }; }, /canonical remote MemoStem server/u],
    ['MCP url', 'plugins/hosts/antigravity/mcp_config.json', (m) => { m.mcpServers.memostem.url = 'https://example.test/mcp'; }, /canonical remote MemoStem server/u],
  ];
  for (const [name, file, mutate, expected] of cases) {
    await t.test(name, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'antigravity-plugin');
      const target = path.join(temporaryRoot, file);
      const manifest = JSON.parse(await readFile(target, 'utf8'));
      mutate(manifest);
      await writeFile(target, JSON.stringify(manifest));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, expected);
    });
  }
  await t.test('extra root file', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'antigravity-extra');
    await writeFile(path.join(temporaryRoot, 'plugins/hosts/antigravity/AGENTS.md'), '# never loaded\n');
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Antigravity plugin folder may contain only/u);
  });
});

test('the CLI may ship its own patch releases but not leave the release major.minor', () => {
  for (const [cli, release, expected] of [
    ['1.0.0', '1.0.0', true],
    ['1.0.1', '1.0.0', true],
    ['1.0.0', '1.0.1', false],
    ['1.1.0', '1.0.0', false],
    ['2.0.0', '1.0.0', false],
    ['1.0.1-rc.1', '1.0.0', false],
  ]) {
    assert.equal(cliVersionFollowsRelease(cli, release), expected, `${cli} vs ${release}`);
  }
  assert.equal(nextCliVersion('1.0.1', '1.0.0'), '1.0.1');
  assert.equal(nextCliVersion('1.0.1', '1.0.1'), '1.0.1');
  assert.equal(nextCliVersion('1.0.1', '1.0.2'), '1.0.2');
  assert.equal(nextCliVersion('1.0.3', '1.1.0'), '1.1.0');
});

test('CLI package stays dependency-free, publishable and aligned with the contract', async (t) => {
  const cases = [
    ['dependency', 'cli/package.json', (m) => { m.dependencies = { chalk: '^5.0.0' }; }, /must not declare dependencies/u],
    ['postinstall', 'cli/package.json', (m) => { m.scripts.postinstall = 'node x.mjs'; }, /must not declare scripts\.postinstall/u],
    ['version major', 'cli/package.json', (m) => { m.version = '9.9.9'; }, /CLI package version 9\.9\.9/u],
    ['version minor', 'cli/package.json', (m) => { m.version = m.version.replace(/\.(\d+)\.\d+$/u, (_, minor) => `.${Number(minor) + 1}.0`); }, /CLI package version/u],
    ['version prerelease', 'cli/package.json', (m) => { m.version = `${m.version}-rc.1`; }, /CLI package version/u],
    ['bin', 'cli/package.json', (m) => { m.bin = { other: './bin/memostem.mjs' }; }, /bin/u],
    ['private root', 'package.json', (m) => { delete m.private; }, /root package\.json must stay private/u],
  ];
  for (const [name, file, mutate, expected] of cases) {
    await t.test(name, async (subtest) => {
      const temporaryRoot = await copyRepository(subtest, 'cli-package');
      const target = path.join(temporaryRoot, file);
      const manifest = JSON.parse(await readFile(target, 'utf8'));
      mutate(manifest);
      await writeFile(target, JSON.stringify(manifest));
      const result = runValidation(temporaryRoot);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, expected);
    });
  }
  await t.test('third-party import', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'cli-import');
    const file = path.join(temporaryRoot, 'cli/src/hosts.mjs');
    await writeFile(file, `import kleur from 'kleur';\n${await readFile(file, 'utf8')}`);
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CLI must stay dependency-free/u);
  });
  await t.test('scope drift', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'cli-scopes');
    const file = path.join(temporaryRoot, 'cli/src/constants.mjs');
    await writeFile(file, (await readFile(file, 'utf8')).replace("  'knowledge:drafts:status',\n", ''));
    const result = runValidation(temporaryRoot);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CLI Codex scopes must be the contract knowledge scopes/u);
  });
});

test('docs must show the Codex login with every knowledge scope', async (t) => {
  const temporaryRoot = await copyRepository(t, 'codex-scopes');
  const readmePath = path.join(temporaryRoot, 'README.md');
  await writeFile(readmePath, (await readFile(readmePath, 'utf8'))
    .replaceAll('--scopes knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status', '--scopes knowledge:drafts:create'));
  const result = runValidation(temporaryRoot);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README must document Codex OAuth with every knowledge scope/u);
});

test('version scripts update every manifest, preserve a newer CLI patch, and guard skill drift', async (t) => {
  await t.test('set-version keeps a higher CLI patch in the same major.minor', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'version-set-patch');
    const cliPkgPath = path.join(temporaryRoot, 'cli/package.json');
    const cliPkg = JSON.parse(await readFile(cliPkgPath, 'utf8'));
    cliPkg.version = '1.0.5';
    await writeFile(cliPkgPath, `${JSON.stringify(cliPkg, null, 2)}\n`);

    const setResult = spawnSync(process.execPath, ['scripts/set-version.mjs', '1.0.2'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(setResult.status, 0, setResult.stderr);
    assert.equal(JSON.parse(await readFile(path.join(temporaryRoot, 'server.json'), 'utf8')).version, '1.0.2');
    assert.equal(JSON.parse(await readFile(cliPkgPath, 'utf8')).version, '1.0.5');

    const checkResult = spawnSync(process.execPath, ['scripts/check-versions.mjs', '1.0.2'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(checkResult.status, 0, checkResult.stderr);
    const mismatchResult = spawnSync(process.execPath, ['scripts/check-versions.mjs', '1.0.3'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(mismatchResult.status, 1);
  });

  await t.test('set-version advances CLI version on a new minor and rejects drifted skills or bad semver', async (subtest) => {
    const temporaryRoot = await copyRepository(subtest, 'version-set-minor');
    const badResult = spawnSync(process.execPath, ['scripts/set-version.mjs', '1.2'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(badResult.status, 1);

    const setMinor = spawnSync(process.execPath, ['scripts/set-version.mjs', '1.1.0'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(setMinor.status, 0, setMinor.stderr);
    assert.equal(JSON.parse(await readFile(path.join(temporaryRoot, 'cli/package.json'), 'utf8')).version, '1.1.0');

    const driftFile = path.join(temporaryRoot, 'cli/skills/memostem/SKILL.md');
    await writeFile(driftFile, `${await readFile(driftFile, 'utf8')}\ndrift\n`);
    const drifted = spawnSync(process.execPath, ['scripts/set-version.mjs', '1.1.1'], { cwd: temporaryRoot, encoding: 'utf8' });
    assert.equal(drifted.status, 1);
    assert.match(drifted.stderr, /skills copies drift/u);
  });
});

test('MCP discovery helpers parse JSON and SSE responses and detect tool name drift', async () => {
  const contract = JSON.parse(await readFile(path.join(root, 'contracts/mcp-compatibility.json'), 'utf8'));
  const complete = contract.tool_access.signed_out_discoverable.map((name) => ({ name }));
  await checkToolNameDrift(contract, async () => ({ tools: complete }));
  await assert.rejects(
    checkToolNameDrift(contract, async () => ({ tools: complete.slice(1) })),
    /contract signed_out_discoverable tools missing from live discovery/u,
  );

  // Unknown live tool fails anonymous discovery.
  const resources = [{ uri: 'ui://memostem/knowledge-candidate-picker.html', mimeType: 'text/html;profile=mcp-app' }];
  await assert.rejects(
    checkMcpDiscovery(contract, async (method) => method === 'tools/list'
      ? { tools: [...contract.anonymous_tools.map((name) => ({ name })), { name: 'undocumented_live_tool' }] }
      : { resources }),
    /live tools missing from contract tool_access/u,
  );

  const jsonRes = new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [] } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  assert.deepEqual(await readDiscoveryResponse(jsonRes, 'tools/list'), { tools: [] });

  const sseRes = new Response('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"resources":[]}}\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
  assert.deepEqual(await readDiscoveryResponse(sseRes, 'resources/list'), { resources: [] });

  const errRes = new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'bad' } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(readDiscoveryResponse(errRes, 'tools/list'), /must return a discovery result/u);

  const badStatus = new Response('nope', { status: 503 });
  await assert.rejects(readDiscoveryResponse(badStatus, 'tools/list'), /HTTP status/u);
});
