import assert from 'node:assert/strict';
import { cp, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// The OpenAI plugin portal takes a ZIP whose skills live inside the archive;
// the MCP server is connected separately (With MCP, Universal URL). The ZIP is
// staged from plugins/memostem only: no committed third copy exists. Its root
// plugin.json is derived from the Codex manifest plus the OpenAI listing copy.

export const portalRootEntries = ['assets', 'plugin.json', 'skills'];
// homepage/repository stay out of the shared fields: the host manifests no
// longer declare them (the directory policy check refuses those addresses in
// plugin-package text), and undefined values would not survive JSON staging.
const sharedManifestFields = ['name', 'version', 'description', 'author', 'keywords'];
const portalSchema = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
export const portalForbiddenNames = ['hooks', '.app.json', '.claude-plugin', '.codex-plugin', '.mcp.json'];
// OpenAI listing copy for the portal ZIP. It lives outside plugins/memostem so
// the native manifests stay the same for every other channel.
const portalInterfacePath = 'contracts/openai-portal-interface.json';
const portalLogoPath = 'assets/logo-mark.png';
// The MCP URL already registered for the portal listing. The portal rejects a
// ZIP that declares another one, so this intentionally differs from the
// endpoint in the host manifests.
const portalMcpUrl = 'https://www.memostem.com/api/mcp';
const forbiddenManifestKeys = ['clientSecret', 'test_credentials', 'reviewer_instructions'];

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function walkFiles(directory, base = directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === '.omc') continue; // ignored local tooling state, never packaged
    const absolute = path.join(directory, entry.name);
    const metadata = await lstat(absolute);
    assert.equal(metadata.isSymbolicLink(), false, `symlinks are not allowed: ${absolute}`);
    if (entry.isDirectory()) files.push(...await walkFiles(absolute, base));
    else if (entry.isFile()) files.push(path.relative(base, absolute).split(path.sep).join('/'));
  }
  return files.sort();
}

export async function listStagedFiles(stageDir) {
  return walkFiles(stageDir);
}

// An existing portal listing requires the ZIP `name` to equal its portal-issued
// plugin ID. That ID stays in the portal and is passed at build time, never committed.
export function assertPortalName(name) {
  assert.match(name, /^[a-z0-9][a-z0-9-]{0,127}$/u, `invalid portal plugin name: ${name}`);
}

export async function buildPortalManifest(root, { name } = {}) {
  const codex = await readJson(path.join(root, 'plugins/hosts/codex/.codex-plugin/plugin.json'));
  const openai = await readJson(path.join(root, portalInterfacePath));
  if (name !== undefined) assertPortalName(name);
  const shared = Object.fromEntries(sharedManifestFields.map((field) => [field, codex[field]]));
  // Local Codex iteration may append a +codex.<stamp> build suffix; ship the release version.
  shared.version = shared.version.replace(/\+codex\.[a-z0-9-]+$/u, '');
  return { $schema: portalSchema, ...shared, ...(name === undefined ? {} : { name }), extensions: { 'com.openai': openai } };
}

// An existing portal listing rejects a ZIP that omits its MCP declaration, so
// `--with-mcp-json` ships the portable config. It is generated at build time with
// the listing's registered URL and is never committed as a file.
export function buildPortalMcpJson() {
  return {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: { memostem: { type: 'streamable-http', url: portalMcpUrl } },
  };
}

// Local tooling (for example .omc/state) can leave ignored files in the tree;
// they must never reach the archive.
const skipLocalState = (source) => !source.split(path.sep).includes('.omc');

export async function stagePortalPackage(root, stageDir, { name, withMcpJson = false } = {}) {
  const pluginRoot = path.join(root, 'plugins/memostem');
  await mkdir(stageDir, { recursive: true });
  await cp(path.join(pluginRoot, 'skills'), path.join(stageDir, 'skills'), { recursive: true, filter: skipLocalState });
  // The logo lives in the repository-root assets/ folder so the Claude plugin
  // folder ships no images; only the PNG the portal listing uses is packaged.
  await mkdir(path.join(stageDir, 'assets'), { recursive: true });
  await cp(path.join(root, portalLogoPath), path.join(stageDir, 'assets', path.basename(portalLogoPath)));
  if (withMcpJson) {
    await writeFile(path.join(stageDir, 'mcp.json'), `${JSON.stringify(buildPortalMcpJson(), null, 2)}\n`);
  }
  await writeFile(
    path.join(stageDir, 'plugin.json'),
    `${JSON.stringify(await buildPortalManifest(root, { name }), null, 2)}\n`,
  );
}

function findForbidden(value, trail = []) {
  const problems = [];
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const here = [...trail, key].join('.');
      if (forbiddenManifestKeys.includes(key)) problems.push(here);
      if (key === 'headers' && child && Object.keys(child).length > 0) problems.push(here);
      if (key === 'apps') problems.push(here);
      problems.push(...findForbidden(child, [...trail, key]));
    }
  }
  return problems;
}

export function assertPortalManifest(manifest, packageVersion, label = 'portal manifest') {
  assert.equal(manifest.version, packageVersion, `${label} version must equal the package version`);
  const problems = findForbidden(manifest);
  assert.deepEqual(problems, [], `${label} must have no apps, secrets or headers: ${problems.join(', ')}`);
}

// Asserts the staged tree is exactly the distributable portal package.
export async function assertPortalStage(root, stageDir, packageVersion, { name, withMcpJson = false } = {}) {
  const expectedRoot = withMcpJson ? [...portalRootEntries, 'mcp.json'].sort() : portalRootEntries;
  assert.deepEqual((await readdir(stageDir)).sort(), expectedRoot, 'portal package root must contain only the allowed entries');
  const files = await listStagedFiles(stageDir);
  for (const file of files) {
    const segments = file.split('/');
    for (const forbidden of portalForbiddenNames) {
      assert.equal(segments.includes(forbidden), false, `portal package must not contain ${forbidden}: ${file}`);
    }
  }
  assert.deepEqual((await readdir(path.join(stageDir, 'skills'))).sort(), ['memostem'], 'portal package must contain exactly one skill: memostem');

  // Skills must be byte-identical to the single authoring source.
  const sourceSkills = path.join(root, 'plugins/memostem/skills');
  const sourceFiles = await walkFiles(sourceSkills);
  const stagedSkillFiles = files.filter((file) => file.startsWith('skills/')).map((file) => file.slice('skills/'.length));
  assert.deepEqual(stagedSkillFiles, sourceFiles, 'portal skill inventory must match plugins/memostem/skills');
  for (const file of sourceFiles) {
    assert.deepEqual(
      await readFile(path.join(stageDir, 'skills', file)),
      await readFile(path.join(sourceSkills, file)),
      `portal skill drift: ${file}`,
    );
  }

  const manifest = await readJson(path.join(stageDir, 'plugin.json'));
  assertPortalManifest(manifest, packageVersion);
  assert.deepEqual(
    manifest,
    await buildPortalManifest(root, { name }),
    'portal manifest must be the shared Codex metadata plus the OpenAI interface only',
  );
  if (withMcpJson) {
    assert.deepEqual(
      await readJson(path.join(stageDir, 'mcp.json')),
      buildPortalMcpJson(),
      'portal mcp.json must equal the generated MCP declaration',
    );
  }
  const logo = manifest.extensions['com.openai'].interface.logo;
  assert.ok(files.includes(logo.replace(/^\.\//u, '')), `portal manifest logo must be packaged: ${logo}`);

  return files;
}
