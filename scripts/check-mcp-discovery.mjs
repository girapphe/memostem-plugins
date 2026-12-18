import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const legacyPickerUri = 'ui://memostem/knowledge-candidate-picker.html';
const pickerV2Uri = 'ui://memostem/knowledge-candidate-picker-v2.html';
const legacyReceiptUri = 'ui://memostem/save-receipt.html';
// Since the save receipt moved into the picker, the server lists only the
// current picker. These cached-host URIs stay readable but are not listed.
const cachedAppUris = [legacyPickerUri, pickerV2Uri, legacyReceiptUri, 'ui://memostem/save-receipt-v2.html'];

function assertFields(schema, fields, label) {
  assert.deepEqual(Object.keys(schema?.properties ?? {}).sort(), [...fields].sort(), label);
}

function fieldTypes(schema) {
  return Object.fromEntries(Object.entries(schema.properties).map(([name, field]) => [name, field.type]));
}

function assertResource(resources, contract) {
  const resource = resources.find(({ uri }) => uri === contract.resource_uri);
  assert.equal(resource?.mimeType, contract.mime_type, `resource MIME for ${contract.resource_uri}`);
}

function assertAppTool(tool, visibility, resource, label) {
  assert.deepEqual(tool?._meta?.ui?.visibility, visibility, `${label} visibility`);
  assert.equal(tool._meta.ui.resourceUri, resource, `${label} resource`);
  assert.deepEqual(tool._meta.securitySchemes, [{ type: 'oauth2', scopes: ['knowledge:drafts:create'] }], `${label} OAuth scope`);
}

export async function checkMcpDiscovery(contract, call, { authenticated = false } = {}) {
  const { mcp_apps: picker, mcp_app_selection: selection, mcp_save_receipt: receipt } = contract;
  const [{ tools }, { resources }] = await Promise.all([call('tools/list'), call('resources/list')]);
  const findTool = (name) => tools.find((tool) => tool.name === name);
  const confirm = findTool(selection.confirm_tool);
  const change = findTool(receipt.change_tool);
  const versioned = resources.some(({ uri }) => uri === picker.resource_uri);
  const pickerUri = versioned ? picker.resource_uri : legacyPickerUri;
  const receiptUri = versioned ? receipt.resource_uri : legacyReceiptUri;
  assertResource(resources, { ...picker, resource_uri: pickerUri });

  if (authenticated) {
    const review = findTool(picker.review_tool)?._meta?.ui;
    const create = findTool(picker.create_tool)?._meta?.ui;
    assert.equal(review?.resourceUri, pickerUri, 'authenticated picker review must bind the picker resource (requires knowledge:drafts:create)');
    assert.ok(Array.isArray(review.visibility) && review.visibility.includes('model'), 'authenticated picker review must be model-visible');
    assert.ok(Array.isArray(create?.visibility) && create.visibility.includes('app'), 'authenticated picker creation must be app-visible (requires knowledge:drafts:create)');
  } else {
    assert.equal(contract.anonymous_tools_scope, 'required_model_visible_discovery_subset');
    // A live tool the contract and docs do not know about is drift to fix.
    const known = new Set([...contract.tool_access.signed_out_discoverable, ...contract.tool_access.signed_in_only, ...contract.tool_access.app_only]);
    const unknown = tools.map(({ name }) => name).filter((name) => !known.has(name));
    assert.deepEqual(unknown, [], 'live tools missing from contract tool_access and the connection guide table');
    for (const name of contract.anonymous_tools) {
      const tool = findTool(name);
      assert.ok(tool, `missing anonymously discoverable tool ${name}`);
      assert.ok(tool._meta?.ui?.visibility?.includes('model') ?? true, `${name} must be model-visible`);
    }
  }

  if (!versioned && !confirm) {
    assert.equal(change, undefined, 'legacy Inbox-only discovery must omit the receipt action');
    assert.ok(!resources.some(({ uri }) => [legacyReceiptUri, receipt.resource_uri].includes(uri)),
      'legacy Inbox-only discovery must omit the receipt resource');
    return 'legacy';
  }

  assertAppTool(confirm, selection.visibility, pickerUri, 'picker confirmation');
  assertFields(confirm.outputSchema, selection.result_fields, 'picker confirmation output fields');
  assert.deepEqual(
    [...confirm.outputSchema.required].sort(),
    selection.result_fields.filter((field) => field !== 'duplicate_count').sort(),
    'required picker confirmation outputs',
  );
  assert.deepEqual(confirm.outputSchema.properties.status.enum, selection.result_statuses, 'picker confirmation statuses');
  assertResource(resources, { ...receipt, resource_uri: receiptUri });

  if (versioned || authenticated) {
    assertAppTool(change, receipt.visibility, receiptUri, 'receipt action');
    assertFields(change.inputSchema, receipt.input_fields, 'receipt input fields');
    assert.deepEqual([...change.inputSchema.required].sort(), [...receipt.input_fields].sort(), 'required receipt inputs');
    assert.deepEqual(fieldTypes(change.inputSchema), {
      batch_id: 'string', item_id: 'string', version: 'integer', action: 'string', receipt_token: 'string',
    }, 'receipt input types');
    assert.deepEqual(change.inputSchema.properties.action.enum, receipt.actions, 'receipt actions');
    assertFields(change.outputSchema, receipt.result_fields, 'receipt output fields');
    assert.deepEqual([...change.outputSchema.required].sort(), [...receipt.result_fields].sort(), 'required receipt outputs');
    assert.deepEqual(fieldTypes(change.outputSchema), {
      id: 'string', title: 'string', version: 'integer', deleted: 'boolean',
    }, 'receipt output types');
  } else {
    assert.equal(change, undefined, 'legacy receipt action requires authenticated discovery');
  }
  if (versioned) {
    for (const uri of cachedAppUris) {
      const { contents = [] } = await call('resources/read', { uri });
      assert.ok(contents.some((content) => content.uri === uri && content.mimeType === picker.mime_type),
        `cached app URI ${uri} must stay readable as an MCP App`);
    }
  }
  return versioned ? 'current' : 'legacy';
}

// Live-only drift check: every tool the contract says is discoverable while
// signed out must still be listed by the real server.
export async function checkToolNameDrift(contract, call) {
  const { tools } = await call('tools/list');
  const live = new Set(tools.map(({ name }) => name));
  const missing = contract.tool_access.signed_out_discoverable.filter((name) => !live.has(name));
  assert.deepEqual(missing, [], 'contract signed_out_discoverable tools missing from live discovery');
}

export async function readDiscoveryResponse(response, method) {
  assert.equal(response.status, 200, `${method} HTTP status`);
  const body = await response.text();
  const payload = JSON.parse(response.headers.get('content-type')?.includes('application/json')
    ? body
    : body.split(/\r?\n/u).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n'));
  assert.ok(payload.result && !payload.error, `${method} must return a discovery result`);
  return payload.result;
}

async function main() {
  const contract = JSON.parse(await readFile(new URL('../contracts/mcp-compatibility.json', import.meta.url), 'utf8'));
  const token = process.env.MEMOSTEM_MCP_DISCOVERY_TOKEN?.trim();
  const call = (bearerToken) => async (method, params = {}) => readDiscoveryResponse(await fetch(contract.endpoint, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(bearerToken ? { authorization: `Bearer ${bearerToken}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  }), method);

  await checkToolNameDrift(contract, call());
  const anonymousShape = await checkMcpDiscovery(contract, call());
  console.log(`Anonymous MCP discovery matches the ${anonymousShape} contract.`);
  if (token) {
    const authenticatedShape = await checkMcpDiscovery(contract, call(token), { authenticated: true });
    console.log(`Authenticated MCP discovery matches the ${authenticatedShape} contract.`);
  } else {
    console.log('Authenticated discovery skipped. Set MEMOSTEM_MCP_DISCOVERY_TOKEN to include it.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
