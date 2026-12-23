# memostem

Install [MemoStem](https://www.memostem.com/plugins) into the AI coding hosts on
this machine with one command. Node.js 22 or later, no dependencies.

It is not published to npm yet. Run it from a checkout of
[girapphe/memostem-plugins](https://github.com/girapphe/memostem-plugins):

```bash
git clone https://github.com/girapphe/memostem-plugins.git
cd memostem-plugins
node cli/bin/memostem.mjs status                           # which hosts are installed
node cli/bin/memostem.mjs install --dry-run                # print the plan; run and write nothing
node cli/bin/memostem.mjs install                          # print the plan, confirm, apply
node cli/bin/memostem.mjs install --host codex,grok --yes  # selected hosts, no prompt
```

Without `--host`, `install` targets every detected host. `--host` takes a
comma-separated list, may be repeated, and accepts `all`. Without `--yes` the
installer asks one yes/no question, and in a non-interactive shell it stops
after printing the plan.

## What each host gets

| Host | `--host` | Actions |
| --- | --- | --- |
| Claude Code | `claude` | `claude plugin marketplace add girapphe/memostem-plugins`, `claude plugin install memostem@memostem` |
| Codex | `codex` | `codex plugin marketplace add girapphe/memostem-plugins --ref main`, `codex plugin add memostem@memostem`, `codex mcp login memostem --scopes knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status` |
| Antigravity | `antigravity` (`agy`) | `agy plugin install https://github.com/girapphe/memostem-plugins/tree/main/plugins/hosts/antigravity` |
| Gemini CLI | `gemini` | `gemini extensions install https://github.com/girapphe/memostem-plugins` |
| Grok Build / Cursor | `cursor` (`grok`, `grok-build`, `grok-bot`) | Adds `mcpServers.memostem` to `~/.cursor/mcp.json`, keeping every other entry, and prints the one-click deep link and skill guidance |
| OpenCode | `opencode` | `opencode mcp add memostem --url https://mcp.memostem.com/mcp --global` (skipped when already configured), copies the skill to `~/.config/opencode/skills/memostem`, then tells you to run `opencode mcp auth memostem` |
| DeepSeek Harness | `dsh` | `dsh plugin --profile web add @girapphe/dsh-plugin-memostem`, then points you to [MemoStem Settings](https://www.memostem.com/settings) to create the `MEMOSTEM_MCP_TOKEN` credential yourself |

Detection looks for the host commands on `PATH` (`claude`, `codex`, `agy`,
`gemini`, `opencode`, `dsh`, and `cursor`, `cursor-agent` or `grok`) and for a
`~/.cursor` folder. It spawns nothing.

## Safety

- MemoStem sign-in happens inside each host through OAuth. The installer never
  asks for, reads, stores, logs or prints API tokens or other secrets. Host
  commands write straight to your terminal; their output never passes through
  the installer.
- Existing configuration is never overwritten. A `memostem` entry already in
  `~/.cursor/mcp.json` or OpenCode's config is left as it is, a file that is
  not valid JSON is reported and left alone, and a `skills/memostem` folder that
  is not the MemoStem skill is not replaced.
- Config files are written through a temporary file and a rename, keeping their
  permissions.

## Removing MemoStem

The installer has no uninstall command. Remove MemoStem with each host's own
command (for Claude Code and Codex, see
[Update or remove](https://github.com/girapphe/memostem-plugins#update-or-remove)),
or delete the `memostem` entry from `~/.cursor/mcp.json` or OpenCode's config.

## Exit codes

`0` success, `1` a host failed or the plan was not applied, `2` usage error.

## License

MIT. Source: [girapphe/memostem-plugins](https://github.com/girapphe/memostem-plugins/tree/main/cli).
