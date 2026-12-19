// Public, non-secret install coordinates. Nothing in this package reads,
// stores, or prints a MemoStem token: OAuth runs inside each host, and the one
// token-based host (dsh) is pointed at the MemoStem Settings page instead.
export const MARKETPLACE_REPO = 'girapphe/memostem-plugins';
export const REPO_URL = 'https://github.com/girapphe/memostem-plugins';
export const ANTIGRAVITY_PLUGIN_URL = `${REPO_URL}/tree/main/plugins/hosts/antigravity`;
export const MCP_URL = 'https://mcp.memostem.com/mcp';
export const PLUGIN_SELECTOR = 'memostem@memostem';
export const SERVER_NAME = 'memostem';
export const CODEX_SCOPES = Object.freeze([
  'knowledge:drafts:create',
  'knowledge:context:read',
  'knowledge:drafts:status',
]);
export const SETTINGS_URL = 'https://www.memostem.com/settings';
export const DSH_PACKAGE = '@girapphe/dsh-plugin-memostem';
export const DSH_PROFILE = 'web';
export const DSH_CREDENTIAL = 'MEMOSTEM_MCP_TOKEN';

// Cursor's MCP install deep link carries the server config as base64 JSON.
export function cursorDeepLink() {
  const config = Buffer.from(JSON.stringify({ url: MCP_URL })).toString('base64');
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(config)}`;
}
