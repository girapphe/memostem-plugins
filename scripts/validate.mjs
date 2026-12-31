import assert from 'node:assert/strict';
import { lstat, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { assertPortalStage, stagePortalPackage } from './lib/portal-package.mjs';
import { secretPatterns } from './lib/secret-patterns.mjs';
import { findSkillDrift, skillCopies } from './lib/skill-copies.mjs';
import { cliVersionFollowsRelease, findVersionMismatches, readManifestVersions } from './lib/versions.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginRoot = path.join(root, 'plugins', 'memostem');
const skillsRoot = path.join(pluginRoot, 'skills');

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const metadata = await lstat(absolute);
    assert.equal(metadata.isSymbolicLink(), false, `symlinks are not allowed: ${absolute}`);
    if (entry.isDirectory()) {
      // dist/ holds ignored, locally built portal ZIPs.
      if (directory === root && entry.name === 'dist') continue;
      files.push(...await walk(absolute));
    }
    else if (entry.isFile()) files.push(absolute);
  }
  return files;
}

const codexMarketplace = await readJson('.agents/plugins/marketplace.json');
const claudeMarketplace = await readJson('.claude-plugin/marketplace.json');
const codexManifest = await readJson('plugins/hosts/codex/.codex-plugin/plugin.json');
const claudeManifest = await readJson('plugins/memostem/.claude-plugin/plugin.json');
const cursorManifest = await readJson('plugins/hosts/cursor/.cursor-plugin/plugin.json');
// The MCP server is declared inline in each host manifest. The Claude directory
// policy refuses the shared MCP config file name anywhere in plugin-package
// text, so no plugin folder file may name it.
const inlineMcpServers = {
  memostem: {
    type: 'http',
    url: 'https://mcp.memostem.com/mcp',
  },
};
const registryManifest = await readJson('server.json');
const packageManifest = await readJson('package.json');
const compatibilityContract = await readJson('contracts/mcp-compatibility.json');

// Claude reads the plugin folder directly, not the separately staged OpenAI ZIP.
// Both the automatic hook location and manifest-declared hooks are forbidden.
// The Codex and Cursor manifests live outside this folder (plugins/hosts/…):
// the directory scanner refuses their inline MCP url, so the submitted Claude
// package must never contain those directories again.
for (const forbiddenDir of ['hooks', '.codex-plugin', '.cursor-plugin']) {
  assert.equal((await readdir(pluginRoot)).includes(forbiddenDir), false, `Claude plugin must not contain a ${forbiddenDir} directory`);
}
for (const [name, manifest] of [['Claude', claudeManifest], ['Codex', codexManifest]]) {
  assert.equal(Object.hasOwn(manifest, 'hooks'), false, `${name} manifest must not declare hooks`);
}

assert.equal(codexMarketplace.name, 'memostem');
assert.equal(codexMarketplace.interface.displayName, 'MemoStem');
assert.equal(codexMarketplace.plugins.length, 1);
assert.deepEqual(codexMarketplace.plugins[0].source, {
  source: 'local',
  path: './plugins/hosts/codex',
});
assert.deepEqual(codexMarketplace.plugins[0].policy, {
  installation: 'AVAILABLE',
  authentication: 'ON_INSTALL',
});

assert.equal(claudeMarketplace.name, 'memostem');
assert.equal(claudeMarketplace.plugins.length, 1);
assert.equal(claudeMarketplace.plugins[0].source, './plugins/memostem');

assert.equal(codexManifest.name, 'memostem');
// Local Codex iteration adds build metadata to refresh the installed snapshot.
// Keep the actual release version aligned with Claude and MCP Registry metadata.
const releaseVersion = codexManifest.version.replace(/\+codex\.[a-z0-9-]+$/u, '');
assert.equal(packageManifest.version, releaseVersion);
assert.equal(registryManifest.version, releaseVersion);
assert.equal(codexManifest.skills, './skills/');
assert.deepEqual(codexManifest.mcpServers, inlineMcpServers, 'Codex manifest must declare the MCP server inline');
assert.match(codexManifest.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+codex\.[a-z0-9-]+)?$/u);
// The directory policy check matches web addresses in plugin-package text even
// in link fields other than the MCP server url, so host manifests carry no
// homepage, repository, author url, or interface URL fields. Those links stay
// in the repository front page and registry metadata, outside the plugin folder.
// That includes the Claude privacyPolicyUrl: the directory only warns when it is
// missing, but refuses an update that adds it as a new web address.
for (const [name, manifest] of [['Claude', claudeManifest], ['Codex', codexManifest], ['Cursor', cursorManifest]]) {
  for (const field of ['homepage', 'repository']) {
    assert.equal(Object.hasOwn(manifest, field), false, `${name} manifest must not declare ${field}`);
  }
}
assert.equal(Object.hasOwn(claudeManifest.author, 'url'), false, 'Claude author must not declare a url');
assert.equal(Object.hasOwn(codexManifest.author, 'url'), false, 'Codex author must not declare a url');
for (const field of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
  assert.equal(Object.hasOwn(codexManifest.interface, field), false, `Codex interface must not declare ${field}`);
}
assert.equal(Object.hasOwn(claudeManifest, 'privacyPolicyUrl'), false, 'Claude manifest must not declare privacyPolicyUrl');
assert.ok(Array.isArray(codexManifest.interface.defaultPrompt));
assert.ok(codexManifest.interface.defaultPrompt.length <= 3);
assert.ok(codexManifest.interface.defaultPrompt.every((prompt) => prompt.length <= 128));

for (const field of [
  'name',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'keywords',
]) {
  assert.deepEqual(claudeManifest[field], field === 'version' ? releaseVersion : codexManifest[field], `manifest drift: ${field}`);
}
assert.equal(claudeMarketplace.plugins[0].version, releaseVersion);
assert.equal(claudeMarketplace.plugins[0].description, codexManifest.description);
// Optional Claude marketplace entry fields (category, tags, homepage), see
// https://code.claude.com/docs/en/plugins/marketplace-reference.md. The
// marketplace entry sits outside the submitted plugin folder, so it keeps the
// canonical homepage even though the manifests no longer declare one.
assert.equal(claudeMarketplace.plugins[0].homepage, 'https://github.com/girapphe/memostem-plugins');
assert.equal(typeof claudeMarketplace.plugins[0].category, 'string');
assert.ok(claudeMarketplace.plugins[0].category.length > 0);
assert.ok(Array.isArray(claudeMarketplace.plugins[0].tags) && claudeMarketplace.plugins[0].tags.length > 0);
assert.ok(claudeMarketplace.plugins[0].tags.every((tag) => typeof tag === 'string' && tag.length > 0));

assert.deepEqual(claudeManifest.mcpServers, inlineMcpServers, 'Claude manifest must declare the MCP server inline');

// Gemini CLI extension manifest: remote MCP only. It carries no credentials or
// headers and no skills, because the single skill authoring copy stays under
// plugins/memostem/skills.
const geminiExtension = await readJson('gemini-extension.json');
assert.deepEqual(geminiExtension, {
  name: 'memostem',
  version: releaseVersion,
  description: codexManifest.description,
  contextFileName: 'GEMINI.md',
  mcpServers: { memostem: { httpUrl: inlineMcpServers.memostem.url } },
}, 'Gemini extension manifest must match the release metadata and canonical endpoint');
// GEMINI.md is the extension's context file. It must carry the core consent and
// destination rules from the shared skill, since the extension ships no skill.
const geminiContextPath = path.join(root, geminiExtension.contextFileName);
assert.equal((await lstat(geminiContextPath)).isFile(), true, 'GEMINI.md must be a regular file');
const geminiContext = await readFile(geminiContextPath, 'utf8');
for (const [rule, pattern] of [
  ['offer only reusable general knowledge', /reusable general knowledge/iu],
  ['explicit consent before saving', /explicit consent/iu],
  ['never send transcripts', /never send[^.]*transcript/iu],
  ['picker selections go to My Knowledge', /My Knowledge/u],
  ['other saves go to Inbox', /Inbox/u],
  ['say where each card went', /where each card (went|was saved)/iu],
  ['host write confirmation is respected', /confirm/iu],
]) {
  assert.match(geminiContext, pattern, `GEMINI.md must state: ${rule}`);
}
assert.ok(geminiContext.length < 8000, 'GEMINI.md is loaded into every Gemini CLI session; keep it short');

// Cursor and Grok Bot read the Cursor-format plugin. Layout and fields follow
// https://github.com/cursor/plugins (schemas/plugin.schema.json and
// schemas/marketplace.schema.json); the shared skills and inline MCP server
// config are reused.
const cursorMarketplace = await readJson('.cursor-plugin/marketplace.json');
assert.equal(cursorMarketplace.name, 'memostem');
assert.equal(cursorMarketplace.plugins.length, 1);
assert.deepEqual(cursorMarketplace.plugins[0], {
  name: 'memostem',
  source: 'plugins/hosts/cursor',
  description: codexManifest.description,
}, 'Cursor marketplace entry must match the release metadata');
for (const field of ['name', 'description', 'homepage', 'repository', 'keywords']) {
  assert.deepEqual(cursorManifest[field], codexManifest[field], `Cursor manifest drift: ${field}`);
}
assert.equal(cursorManifest.version, releaseVersion, 'Cursor manifest version must match the release version');
// One release version across every manifest (docs/demos is excluded on purpose).
assert.deepEqual(
  findVersionMismatches(await readManifestVersions(root), releaseVersion),
  [],
  `every manifest must carry release version ${releaseVersion}`,
);
// Cursor schema allows only author name and email; the email is omitted because
// the Claude directory scanner refuses email addresses in plugin-package text.
assert.deepEqual(cursorManifest.author, { name: codexManifest.author.name }, 'Cursor author carries only the name');
assert.equal(cursorManifest.displayName, 'MemoStem');
assert.equal(cursorManifest.license, 'MIT');
assert.match(cursorManifest.name, /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/u, 'Cursor plugin name must be kebab-case');
assert.equal(cursorManifest.skills, './skills/');
assert.deepEqual(cursorManifest.mcpServers, inlineMcpServers, 'Cursor manifest must declare the MCP server inline');
assert.equal(Object.hasOwn(cursorManifest, 'hooks'), false, 'Cursor manifest must not declare hooks');
assert.equal(
  inlineMcpServers.memostem.url,
  registryManifest.remotes[0].url,
  'Cursor/Claude MCP URL must match server.json',
);
// The directory policy check matches the logo URL in package text, so the
// Cursor manifest carries no logo field. The logo asset stays at the
// repository root for the OpenAI portal ZIP.
assert.equal(Object.hasOwn(cursorManifest, 'logo'), false, 'Cursor manifest must not declare a logo URL');
assert.equal((await lstat(path.join(root, 'assets/logo-mark.png'))).isFile(), true, 'root assets/logo-mark.png must exist');
// The Claude directory policy refuses images or fonts it cannot check, so the
// plugin folder ships no icon image; the listing icon stays out of the package
// even though the manifest icon field itself is only a warning there.
assert.equal(Object.hasOwn(claudeManifest, 'icon'), false, 'Claude manifest must not declare an icon file');
assert.equal(Object.hasOwn(codexManifest.interface, 'logo'), false, 'Codex manifest must not point at an image inside the plugin folder');
assert.equal(Object.hasOwn(cursorMarketplace.plugins[0], 'hooks'), false);
assert.equal(packageManifest.description, codexManifest.description);
assert.equal(registryManifest.description, codexManifest.description);

// Antigravity reads a native plugin directory (`agy plugin validate
// plugins/hosts/antigravity --strict`; install with `agy plugin install` and the
// GitHub tree URL of that folder). The loader takes skills only from skills/
// and MCP servers only from mcp_config.json at the plugin root, and silently
// drops unknown manifest fields, so the folder and manifest are allowlisted.
const antigravityRoot = path.join(root, 'plugins/hosts/antigravity');
const antigravityManifest = await readJson('plugins/hosts/antigravity/.antigravity-plugin/plugin.json');
assert.deepEqual(
  (await readdir(antigravityRoot)).filter((entry) => entry !== '.DS_Store').sort(),
  ['.antigravity-plugin', 'assets', 'mcp_config.json', 'skills'],
  'Antigravity plugin folder may contain only its manifest, logo, MCP config and skills',
);
assert.deepEqual((await readdir(path.join(antigravityRoot, '.antigravity-plugin'))).filter((entry) => entry !== '.DS_Store'), ['plugin.json']);
assert.deepEqual(
  Object.keys(antigravityManifest),
  ['name', 'displayName', 'version', 'description', 'logo', 'author', 'homepage', 'repository', 'license', 'keywords', 'suggestedPrompts'],
  'Antigravity manifest may declare only the documented native fields, in canonical order',
);
for (const field of ['name', 'description', 'keywords']) {
  assert.deepEqual(antigravityManifest[field], codexManifest[field], `Antigravity manifest drift: ${field}`);
}
assert.equal(antigravityManifest.version, releaseVersion, 'Antigravity manifest version must match the release version');
assert.equal(antigravityManifest.displayName, 'MemoStem');
assert.deepEqual(antigravityManifest.author, { name: codexManifest.author.name }, 'Antigravity author carries only the name');
assert.equal(antigravityManifest.license, 'MIT');
assert.equal(antigravityManifest.homepage, 'https://www.memostem.com/plugins');
assert.equal(antigravityManifest.repository, registryManifest.repository.url);
assert.deepEqual(antigravityManifest.suggestedPrompts, codexManifest.interface.defaultPrompt, 'Antigravity suggested prompts must match the Codex default prompts');
assert.ok(antigravityManifest.suggestedPrompts.length <= 3, 'Antigravity shows at most 3 suggested prompts');
assert.equal(antigravityManifest.logo, 'assets/logo-mark.png', 'Antigravity logo must be a relative path inside the plugin');
assert.deepEqual(
  (await readdir(path.join(antigravityRoot, 'assets'))).filter((entry) => entry !== '.DS_Store'),
  ['logo-mark.png'],
  'Antigravity assets may contain only the logo',
);
assert.deepEqual(
  await readFile(path.join(antigravityRoot, antigravityManifest.logo)),
  await readFile(path.join(root, 'assets/logo-mark.png')),
  'Antigravity logo must be byte-identical to assets/logo-mark.png',
);
// Antigravity Streamable HTTP servers take a bare url; no headers or tokens.
assert.deepEqual(
  JSON.parse(await readFile(path.join(antigravityRoot, 'mcp_config.json'), 'utf8')),
  { mcpServers: { memostem: { url: inlineMcpServers.memostem.url } } },
  'Antigravity mcp_config.json must declare only the canonical remote MemoStem server',
);

// Unified installer (cli/). It is the one publishable npm
// package here; the repository root stays private. It must stay
// dependency-free and agree with the manifests on endpoint, scopes and version.
const cliManifest = await readJson('cli/package.json');
assert.equal(packageManifest.private, true, 'root package.json must stay private');
assert.equal(cliManifest.name, 'memostem');
assert.ok(
  cliVersionFollowsRelease(cliManifest.version, releaseVersion),
  `CLI package version ${cliManifest.version} must keep release ${releaseVersion}'s major.minor with an equal or higher patch`,
);
assert.equal(Object.hasOwn(cliManifest, 'private'), false, 'the CLI package is publishable');
assert.equal(cliManifest.type, 'module');
assert.equal(cliManifest.license, 'MIT');
assert.deepEqual(cliManifest.bin, { memostem: './bin/memostem.mjs' });
assert.deepEqual(cliManifest.engines, { node: '>=22' });
assert.deepEqual(cliManifest.files, ['bin/', 'src/', 'skills/', 'README.md', 'LICENSE']);
for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies']) {
  assert.equal(Object.hasOwn(cliManifest, field), false, `CLI package must not declare ${field}`);
}
for (const hook of ['prepare', 'preinstall', 'install', 'postinstall']) {
  assert.equal(Object.hasOwn(cliManifest.scripts ?? {}, hook), false, `CLI package must not declare scripts.${hook}`);
}
assert.match(await readFile(path.join(root, 'cli/bin/memostem.mjs'), 'utf8'), /^#!\/usr\/bin\/env node\n/u, 'CLI bin needs a node shebang');
assert.deepEqual(await readFile(path.join(root, 'cli/LICENSE')), await readFile(path.join(root, 'LICENSE')), 'cli/LICENSE must match LICENSE');
const cliConstants = await import(new URL('../cli/src/constants.mjs', import.meta.url));
assert.equal(cliConstants.MCP_URL, inlineMcpServers.memostem.url, 'CLI endpoint must match the manifests');
assert.equal(cliConstants.REPO_URL, registryManifest.repository.url, 'CLI repository must match server.json');
assert.deepEqual(
  cliConstants.CODEX_SCOPES,
  compatibilityContract.oauth_scopes.filter((scope) => scope !== 'openid'),
  'CLI Codex scopes must be the contract knowledge scopes',
);
for (const file of (await walk(path.join(root, 'cli'))).filter((name) => /\.m?js$/u.test(name))) {
  const source = await readFile(file, 'utf8');
  for (const [, specifier] of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/gu)) {
    assert.ok(specifier.startsWith('node:') || specifier.startsWith('.'), `CLI must stay dependency-free: ${path.relative(root, file)} imports ${specifier}`);
  }
}

assert.deepEqual(compatibilityContract, {
  schema_version: 2,
  authentication: 'mixed_lazy',
  guest_shelf: {
    save_tool: 'save_guest_knowledge_bundles',
    refresh_link_tool: 'refresh_guest_knowledge_shelf_link',
    claim_tool: 'claim_guest_knowledge_workspace',
    card_limit: 10,
    retention_days: 90,
    workspace_token: 'opaque_continuation_credential_never_display',
    review_url: 'short_lived_read_only_link',
  },
  mcp_apps: {
    review_tool: 'review_knowledge_bundle_candidates',
    resource_uri: 'ui://memostem/knowledge-candidate-picker-v3.html',
    mime_type: 'text/html;profile=mcp-app',
    create_tool: 'create_knowledge_bundle_drafts',
    fallback: 'text_selection',
  },
  mcp_app_selection: {
    confirm_tool: 'confirm_knowledge_bundle_selection',
    visibility: ['app'],
    token_source: 'review_tool_result_meta',
    approval: 'owner_inbox_approval_checks',
    result_statuses: ['approved', 'partial', 'pending', 'inactive'],
    result_fields: [
      'status',
      'batch_id',
      'created',
      'bundle_count',
      'approved_count',
      'pending_count',
      'duplicate_count',
      'failed_count',
      'destinations',
      'saved_cards',
      'receipt_path',
      'receipt_url',
      'candidates',
      'knowledge_path',
      'knowledge_url',
      'review_path',
      'review_url',
      'review_flags',
    ],
    knowledge_path: '/my-knowledge',
    fallback_tool: 'create_knowledge_bundle_drafts',
  },
  mcp_save_receipt: {
    change_tool: 'change_memostem_saved_card',
    visibility: ['app'],
    resource_uri: 'ui://memostem/knowledge-candidate-picker-v3.html',
    mime_type: 'text/html;profile=mcp-app',
    token_source: 'confirm_tool_result_meta',
    actions: ['delete', 'restore'],
    input_fields: ['batch_id', 'item_id', 'version', 'action', 'receipt_token'],
    result_fields: ['id', 'title', 'version', 'deleted'],
  },
  endpoint: inlineMcpServers.memostem.url,
  oauth_scopes: [
    'openid',
    'knowledge:drafts:create',
    'knowledge:context:read',
    'knowledge:drafts:status',
  ],
  required_tools: [
    'check_memostem_connection',
    'create_card_drafts',
    'create_knowledge_bundle_drafts',
    'get_draft_batch_status',
    'get_knowledge_context',
    'get_topic_context',
    'list_knowledge_catalog',
    'search_knowledge',
    'review_knowledge_bundle_candidates',
  ],
  optional_tools: [
    'save_private_note',
    'undo_private_note_save',
  ],
  onboarding_resource_uri: 'ui://memostem/onboarding.html',
  tool_access: {
    signed_out_discoverable: [
      'browse_memostem_cards',
      'check_memostem_connection',
      'claim_guest_knowledge_workspace',
      'connect_memostem',
      'create_card_drafts',
      'create_knowledge_bundle_drafts',
      'get_card_neighborhood',
      'preview_knowledge_bundle',
      'refresh_guest_knowledge_shelf_link',
      'save_guest_knowledge_bundles',
      'start_memostem',
      'validate_knowledge_bundle',
    ],
    signed_in_only: [
      'get_draft_batch_status',
      'get_knowledge_context',
      'get_topic_context',
      'list_knowledge_catalog',
      'review_knowledge_bundle_candidates',
      'save_private_note',
      'search_knowledge',
      'suggest_knowledge_context',
      'undo_private_note_save',
    ],
    app_only: [
      'app_create_note',
      'app_delete_card',
      'app_get_note',
      'app_list_notes',
      'app_make_note_card',
      'app_organize_note',
      'app_rate_card',
      'app_restore_card',
      'app_restore_note',
      'app_save_detailed_note',
      'app_set_card_favorite',
      'app_trash_note',
      'app_update_card',
      'app_update_note',
      'change_memostem_saved_card',
      'confirm_knowledge_bundle_selection',
      'get_card_browser_map',
      'get_knowledge_app_explorer',
      'get_knowledge_app_messages',
      'get_knowledge_app_page',
      'get_knowledge_notes_access',
      'get_knowledge_write_access',
      'request_knowledge_notes_access',
      'request_knowledge_write_access',
      'search_card_browser',
    ],
    write_tools: [
      'app_create_note',
      'app_delete_card',
      'app_make_note_card',
      'app_organize_note',
      'app_rate_card',
      'app_restore_card',
      'app_restore_note',
      'app_save_detailed_note',
      'app_set_card_favorite',
      'app_trash_note',
      'app_update_card',
      'app_update_note',
      'change_memostem_saved_card',
      'claim_guest_knowledge_workspace',
      'confirm_knowledge_bundle_selection',
      'create_card_drafts',
      'create_knowledge_bundle_drafts',
      'get_topic_context',
      'refresh_guest_knowledge_shelf_link',
      'request_knowledge_notes_access',
      'request_knowledge_write_access',
      'save_guest_knowledge_bundles',
      'save_private_note',
      'undo_private_note_save',
    ],
    optional_tools: [
      'app_create_note',
      'app_delete_card',
      'app_get_note',
      'app_list_notes',
      'app_make_note_card',
      'app_organize_note',
      'app_rate_card',
      'app_restore_card',
      'app_restore_note',
      'app_save_detailed_note',
      'app_set_card_favorite',
      'app_trash_note',
      'app_update_card',
      'app_update_note',
      'get_card_browser_map',
      'get_knowledge_app_explorer',
      'get_knowledge_app_messages',
      'get_knowledge_app_page',
      'get_knowledge_notes_access',
      'get_knowledge_write_access',
      'request_knowledge_notes_access',
      'request_knowledge_write_access',
      'save_private_note',
      'undo_private_note_save',
    ],
  },
  anonymous_tools_scope: 'required_model_visible_discovery_subset',
  anonymous_tools: [
    'check_memostem_connection',
    'claim_guest_knowledge_workspace',
    'connect_memostem',
    'create_card_drafts',
    'create_knowledge_bundle_drafts',
    'preview_knowledge_bundle',
    'refresh_guest_knowledge_shelf_link',
    'save_guest_knowledge_bundles',
    'start_memostem',
    'validate_knowledge_bundle',
  ],
  fixtures: {
    create_knowledge_bundle_drafts: 'plugins/memostem/skills/memostem/references/atomic-memo-flashcard.json',
  },
  examples: {
    merge_resolution_proposal: 'plugins/memostem/skills/memostem/references/merge-proposal.json',
  },
});
const appSelection = compatibilityContract.mcp_app_selection;
const saveReceipt = compatibilityContract.mcp_save_receipt;
assert.equal(appSelection.fallback_tool, compatibilityContract.mcp_apps.create_tool, 'picker fallback must be the pending creation tool');
// The picker renders the save receipt, so the receipt action binds the picker resource.
assert.equal(saveReceipt.resource_uri, compatibilityContract.mcp_apps.resource_uri, 'receipt action must bind the picker resource');
for (const [toolName, fixturePath] of Object.entries(compatibilityContract.fixtures)) {
  assert.ok(compatibilityContract.required_tools.includes(toolName), `${toolName} fixture must name a required tool`);
  const fixtureMetadata = await lstat(path.join(root, fixturePath));
  assert.equal(fixtureMetadata.isFile(), true, `${toolName} fixture must point to a file`);
  assert.equal(fixtureMetadata.isSymbolicLink(), false, `${toolName} fixture must not be a symlink`);
}
for (const [exampleName, examplePath] of Object.entries(compatibilityContract.examples)) {
  const metadata = await lstat(path.join(root, examplePath));
  assert.equal(metadata.isFile(), true, `${exampleName} example must point to a file`);
  assert.equal(metadata.isSymbolicLink(), false, `${exampleName} example must not be a symlink`);
}

assert.equal(registryManifest.name, 'io.github.girapphe/memostem');
assert.equal(registryManifest.title, 'MemoStem');
assert.equal(typeof registryManifest.description, 'string');
assert.ok(
  registryManifest.description.length <= 100,
  'MCP Registry description must be at most 100 characters',
);
assert.deepEqual(registryManifest.repository, {
  url: 'https://github.com/girapphe/memostem-plugins',
  source: 'github',
});
assert.deepEqual(registryManifest.remotes, [{
  type: 'streamable-http',
  url: 'https://mcp.memostem.com/mcp',
}]);
assert.equal('packages' in registryManifest, false);

const readme = await readFile(path.join(root, 'README.md'), 'utf8');
const proactiveSkillSource = await readFile(path.join(skillsRoot, 'memostem', 'SKILL.md'), 'utf8');
const connectionGuide = await readFile(path.join(root, 'docs', 'mcp.md'), 'utf8');
const codexLogin = `codex mcp login memostem --scopes ${compatibilityContract.oauth_scopes.filter((scope) => scope !== 'openid').join(',')}`;
for (const [label, source] of [['README', readme], ['connection guide', connectionGuide]]) {
  assert.ok(source.includes(codexLogin), `${label} must document Codex OAuth with every knowledge scope: ${codexLogin}`);
  assert.ok(source.includes('check_memostem_connection'), `${label} must document the live connection check`);
}
for (const toolName of compatibilityContract.required_tools) {
  assert.ok(readme.includes(toolName), `README must describe required tool ${toolName}`);
}
for (const toolName of compatibilityContract.optional_tools) {
  assert.ok(readme.includes(toolName), `README must describe optional tool ${toolName}`);
}
for (const [label, source] of [['README', readme], ['connection guide', connectionGuide]]) {
  for (const requiredContract of [
    'get_topic_context',
    'knowledge:context:read',
    'knowledge:drafts:status',
    'list_knowledge_catalog',
    'search_knowledge',
    'get_knowledge_context',
    'get_draft_batch_status',
    'resolution_proposal',
    'active',
    'pending',
    'archived',
    'superseded',
    'trashed',
  ]) {
    assert.ok(source.includes(requiredContract), `${label} must describe ${requiredContract}`);
  }
  for (const defaultScope of ['openid', 'knowledge:drafts:create', 'knowledge:context:read']) {
    assert.ok(source.includes(defaultScope), `${label} must document the ${defaultScope} ChatGPT default`);
  }
  assert.match(source, /reconnect|reconsent|consent again/iu, `${label} must explain read-scope reconsent`);
  assert.doesNotMatch(source, /full-product admin override/iu, `${label} must not advertise an admin-only read gate`);
}
for (const requiredUrl of [
  'https://www.memostem.com/plugins',
  'https://www.memostem.com/privacy',
  'https://www.memostem.com/terms',
  'https://www.memostem.com/support',
  'https://mcp.memostem.com/mcp',
]) {
  assert.match(readme, new RegExp(requiredUrl.replaceAll('.', '\\.')), `README must include ${requiredUrl}`);
}

// Every tool in the contract must appear in the connection guide's access table
// row (`tool` | availability | read/write) with matching access group and
// read/write status, with no extra or duplicate rows, and in the README unless app-only.
const toolAccess = compatibilityContract.tool_access;
const allKnownTools = [...toolAccess.signed_out_discoverable, ...toolAccess.signed_in_only, ...toolAccess.app_only];
assert.equal(new Set(allKnownTools).size, allKnownTools.length, 'a tool may appear in only one access group');
for (const tool of toolAccess.write_tools) assert.ok(allKnownTools.includes(tool), `write tool ${tool} must be a known tool`);
for (const tool of toolAccess.optional_tools) assert.ok(allKnownTools.includes(tool), `optional tool ${tool} must be a known tool`);
const accessSection = connectionGuide.split('## Tool access reference')[1]?.split('\n## ')[0] ?? '';
const accessRows = accessSection.split('\n').filter((line) => line.startsWith('| `'));
const documentedTools = accessRows.map((line) => line.match(/^\| `([^`]+)` \|/u)?.[1]).filter(Boolean);
assert.equal(new Set(documentedTools).size, documentedTools.length, 'connection guide access table must not repeat a tool');
const extraDocumentedTools = documentedTools.filter((tool) => !allKnownTools.includes(tool));
assert.deepEqual(extraDocumentedTools, [], 'connection guide access table must not list tools absent from the contract');
for (const tool of allKnownTools) {
  const row = accessRows.find((line) => line.startsWith(`| \`${tool}\` |`));
  assert.ok(row, `connection guide access table must list ${tool}`);
  const cells = row.split('|').map((cell) => cell.trim());
  assert.equal(/\bWrite\b/u.test(cells[3]), toolAccess.write_tools.includes(tool), `access table read/write must match the contract for ${tool}`);
  if (toolAccess.app_only.includes(tool)) {
    assert.match(cells[2], /^App-only\b/u, `${tool} must be app-only in the access table`);
  } else {
    if (toolAccess.signed_out_discoverable.includes(tool)) {
      assert.match(cells[2], /signed out/iu, `${tool} must be signed-out discoverable in the access table`);
    } else {
      assert.match(cells[2], /^Signed in\b/u, `${tool} must be signed-in only in the access table`);
      assert.doesNotMatch(cells[2], /signed out|App-only/iu, `${tool} must not be marked signed-out or app-only in the access table`);
    }
    assert.ok(readme.includes(tool), `README must mention ${tool}`);
  }
}
assert.ok(readme.includes('get_card_browser_map'), 'README must mention the app-only card browser topic map');
assert.ok(readme.includes('search_card_browser'), 'README must mention the app-only card browser search');
for (const tool of ['suggest_knowledge_context', 'get_card_neighborhood']) {
  assert.ok(proactiveSkillSource.includes(tool), `skill must describe ${tool}`);
}

const expectedSkills = [
  'memostem',
];
// Reject files and unknown skill directories as well as known maintenance
// skills: adding a new developer workflow must never expand the public package.
const skillEntries = (await readdir(skillsRoot)).sort();
assert.deepEqual(skillEntries, expectedSkills, 'public plugin may contain only memostem');

for (const skill of expectedSkills) {
  const source = await readFile(path.join(skillsRoot, skill, 'SKILL.md'), 'utf8');
  assert.match(source, /^---\n[\s\S]*?\n---\n/u, `${skill} must have YAML frontmatter`);
  assert.match(source, new RegExp(`^name: "${skill}"$`, 'mu'), `${skill} name must match its directory`);
  assert.match(source, /^description: .+$/mu, `${skill} must have a description`);
}

const proactiveCaptureSkill = await readFile(
  path.join(skillsRoot, 'memostem', 'SKILL.md'),
  'utf8',
);
assert.match(proactiveCaptureSkill, /natural\s+stopping\s+point/iu);
assert.match(proactiveCaptureSkill, /offer itself is not consent/iu);
assert.match(proactiveCaptureSkill, /clear affirmative reply to that specific offer/iu);
assert.match(proactiveCaptureSkill, /at most one offer per topic/iu);
assert.match(proactiveCaptureSkill, /private and pending/iu);
for (const requiredFallbackContract of [
  'current conversation has no eligible candidate',
  'context that the host actually provides for this request',
  'Invoking MemoStem authorizes candidate discovery, not a write',
]) {
  assert.ok(
    proactiveCaptureSkill.includes(requiredFallbackContract),
    `capture skill must preserve the recent-context fallback contract: ${requiredFallbackContract}`,
  );
}
assert.match(
  proactiveCaptureSkill,
  /If no recent conversation context is available, say so/iu,
  'capture skill must report unavailable recent conversation context',
);
assert.match(
  proactiveCaptureSkill,
  /never the source conversation or its history/iu,
  'capture skill must not transfer the recent source conversation',
);
for (const requiredContract of [
  'check_memostem_connection',
  'knowledge:drafts:create',
  'get_topic_context',
  'knowledge:context:read',
  'lifecycle_states',
  'active confirmed',
  'Read-only requests',
  'must not create drafts',
  'knowledge_scope: "general_knowledge"',
  'request_id',
  'bundle_count',
  'answer_summary',
  'references/atomic-memo-flashcard.json',
]) {
  assert.ok(proactiveCaptureSkill.includes(requiredContract), `capture skill must describe ${requiredContract}`);
}
assert.match(proactiveCaptureSkill, /Never call either\s+app-only tool/u, 'capture skill must forbid model calls to app-only write tools');
assert.match(proactiveCaptureSkill, /Report only confirmed destinations, counts, and links/u, 'capture skill must report confirmed outcomes');
assert.match(proactiveCaptureSkill, /point the person to the\s+picker’s save result/u, 'capture skill must use the picker result when chat has no receipt');
const captureGuide = await readFile(path.join(root, 'plugins/memostem/skills/memostem/references/capture-workflows.md'), 'utf8');
assert.match(captureGuide, /If you receive no confirmed outcome, direct\s+the person to the picker’s save result/u);
const missingSaveResult = /\b(?:without (?:an? )?(?:(?:confirmed|picker|save) )?(?:result|outcome|receipt)|no (?:(?:confirmed|picker|save) )?(?:result|outcome|receipt)(?: (?:appears|arrives|is available))?)/iu;
const assertMyKnowledgeSave = /^(?:always )?(?:say|report|tell|claim|assume)\b[^.!?]{0,100}\b(?:saved to|went to|added to|in) My Knowledge\b/iu;
for (const [label, source] of [['skill', proactiveCaptureSkill], ['capture guide', captureGuide], ['MCP guide', connectionGuide]]) {
  const unsupportedSaveClaim = source.replace(/\s+/gu, ' ').split(/[.!?]+/u).some((sentence) => {
    const [condition, instruction = ''] = sentence.split(/,\s*/u, 2);
    return missingSaveResult.test(condition) && assertMyKnowledgeSave.test(instruction);
  });
  assert.equal(unsupportedSaveClaim, false, `${label} must not instruct models to claim My Knowledge without confirmation`);
}
for (const toolName of [appSelection.confirm_tool, saveReceipt.change_tool]) {
  assert.ok(proactiveCaptureSkill.includes(toolName), `capture skill must identify app-only tool ${toolName}`);
  assert.ok(connectionGuide.includes(toolName), `connection guide must document app-only tool ${toolName}`);
}
const captureExample = await readJson('plugins/memostem/skills/memostem/references/atomic-memo-flashcard.json');
assert.deepEqual(captureExample.bundles.map((bundle) => bundle.knowledge_type), ['concept', 'question']);
const mergeProposalExample = await readJson('plugins/memostem/skills/memostem/references/merge-proposal.json');
assert.equal(mergeProposalExample.bundles[0].resolution_proposal.action, 'merge');
assert.equal(mergeProposalExample.bundles[0].resolution_proposal.expected_target_version, 3);
assert.ok(mergeProposalExample.bundles[0].resolution_proposal.source_item_ids.includes(
  mergeProposalExample.bundles[0].resolution_proposal.target_item_id,
));
// The actual application schema validates this public fixture in the app's
// contract tests; this repository checks packaging without copying that schema.
assert.ok(codexManifest.interface.defaultPrompt.some((prompt) => prompt.includes('atomic memo')));
assert.ok(codexManifest.interface.defaultPrompt.some((prompt) => prompt.includes('connection')));
assert.ok(codexManifest.interface.defaultPrompt.some((prompt) => prompt.startsWith('Start MemoStem.')));
assert.ok(codexManifest.interface.defaultPrompt.some((prompt) => prompt.includes('Connect if needed')));
assert.ok(codexManifest.interface.capabilities.includes('Owner-scoped lifecycle context retrieval'));
assert.ok(codexManifest.interface.defaultPrompt.every((prompt) => !/decision draft|recall.*confirmed/iu.test(prompt)));
const proactiveCaptureAgent = await readFile(
  path.join(skillsRoot, 'memostem', 'agents', 'openai.yaml'),
  'utf8',
);
assert.match(proactiveCaptureAgent, /allow_implicit_invocation:\s*true/u);
assert.match(proactiveCaptureAgent, /Reply in the user's current language, or the host locale/u);

// The Claude directory refuses a plugin folder holding files other than
// Markdown, text, JSON or YAML (for example SVG or scripts) unless the
// organization is Verified, and blocks images or fonts it cannot check. The
// plugin folder therefore ships no images or fonts; the logo lives in the
// repository-root assets/ folder.
const claudeDirectoryFile = /\.(md|txt|json|ya?ml)$|\/(LICENSE|\.gitignore)$/iu;
for (const file of await walk(pluginRoot)) {
  const relative = path.relative(pluginRoot, file).replaceAll('\\', '/');
  if (relative === '.DS_Store' || relative.split('/').includes('.omc')) continue;
  assert.match(`/${relative}`, claudeDirectoryFile, `plugins/memostem/${relative} is not an allowed Claude directory file type`);
}

const publicFiles = await walk(root);
const trackedCandidates = publicFiles.filter((file) => !file.includes(`${path.sep}.git${path.sep}`));
const forbiddenRoots = [
  'apps/',
  'packages/',
  'migrations/',
  'drizzle/',
  'schema.sql',
];
for (const file of trackedCandidates) {
  const relative = path.relative(root, file).replaceAll('\\', '/');
  assert.equal(
    forbiddenRoots.some((prefix) => relative === prefix || relative.startsWith(prefix)),
    false,
    `private application path is not allowed: ${relative}`,
  );
}

// Only the shared support mailbox may be published. A personal girapphe.com
// address in any public file fails validation.
const girapheAddress = /[a-z0-9._%+-]+@girapphe\.com/giu;
for (const file of trackedCandidates) {
  const relative = path.relative(root, file).replaceAll('\\', '/');
  if (relative.startsWith('.omc/')) continue;
  const text = await readFile(file, 'utf8');
  for (const address of text.match(girapheAddress) ?? []) {
    assert.equal(address.toLowerCase(), 'support@girapphe.com', `only support@girapphe.com may be published; found ${address} in ${relative}`);
  }
}

for (const file of trackedCandidates) {
  const source = await readFile(file, 'utf8');
  for (const pattern of secretPatterns) {
    assert.equal(pattern.test(source), false, `possible secret in ${path.relative(root, file)}`);
  }
}

// Every host package carries a byte-identical skills copy next to its
// manifest, because its installer copies one directory and cannot resolve the
// authoring skills across directories. This runs after the secret scan above
// so a leaked file still fails as a secret.
for (const copy of skillCopies) {
  assert.deepEqual((await readdir(path.join(root, copy))).filter((entry) => entry !== '.DS_Store').sort(), expectedSkills, `${copy} may contain only memostem`);
}
const skillDrift = await findSkillDrift(root);
assert.deepEqual(skillDrift, [], `skills drift from plugins/memostem/skills (run npm run skills:sync):\n${skillDrift.join('\n')}`);

// The OpenAI portal ZIP is staged from plugins/memostem only. Build it in a
// temporary directory and assert its exact shape, so a hook, App reference or
// credential cannot slip in.
const stage = await mkdtemp(path.join(os.tmpdir(), 'memostem-portal-validate-'));
try {
  await stagePortalPackage(root, stage);
  await assertPortalStage(root, stage, packageManifest.version);
} finally {
  await rm(stage, { recursive: true, force: true });
}

console.log('MemoStem public plugin boundary and manifests are valid.');
