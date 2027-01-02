# MemoStem MCP connection guide

MemoStem captures independently teachable general knowledge from AI conversations.
A connected client can suggest one reusable idea at a natural stopping point,
but MemoStem accepts only concise material a person clearly agrees to select
from the current conversation. Chat saves create private drafts in Inbox for
approval. A person's **Save** click in the hosted picker can send eligible
checked cards straight to My Knowledge. MemoStem accepts only the selected
knowledge.

## Endpoint and tools

The production Streamable HTTP endpoint is:

```text
https://mcp.memostem.com/mcp
```

MemoStem uses mixed, lazy authentication. Without an account,
`save_guest_knowledge_bundles` keeps up to ten specifically selected general
knowledge cards in a private 90-day shelf. Reuse its opaque `workspace_token`
only as a tool argument; never display, log, or put it in a URL. The separate
short-lived `review_url` opens a read-only shelf. At the limit, the person can
agree to connect; `claim_guest_knowledge_workspace` starts OAuth and then
transfers those same cards into owner-scoped private pending review. A claim
reports the transferred count and review link. A repeat can report previously
transferred cards, so check the linked batches for their current state.
`validate_knowledge_bundle` and
`preview_knowledge_bundle` inspect one selected bundle without saving it.
`start_memostem` presents localized onboarding; `connect_memostem` starts
read-scope OAuth and shows the owner's topic labels after connection. Neither
creates knowledge.

`anonymous_tools` in the compatibility contract is the required model-visible
subset of tools discoverable without credentials. The host can also discover
card-browser tools and the app-only picker confirmation and receipt action.
Discovery, app or model visibility, and permission to execute are separate.
Some discoverable tools, including connected creation, still require OAuth
with the relevant scope to execute.

If `check_memostem_connection` returns `reconnect_pending`, the connection has
no granted scopes and exposes only the connection check. Open the returned
`reconnect_url`, click **Allow** on the highlighted row in MemoStem Settings,
and retry. In Claude, use **Refresh tools list** in the connector settings if
the old tool list remains after a successful check.

Protected tools are exposed from the scopes the signed-in owner grants:

- `check_memostem_connection`
- `create_knowledge_bundle_drafts` and compatible `create_card_drafts` with
  `knowledge:drafts:create`
- `get_topic_context` with `knowledge:context:read`
- `list_knowledge_catalog`, `search_knowledge`, and `get_knowledge_context`
  with `knowledge:context:read`
- `get_draft_batch_status` with `knowledge:drafts:status`
- `review_knowledge_bundle_candidates` with `knowledge:drafts:create`

With picker direct save enabled, the hosted App can call
`confirm_knowledge_bundle_selection` and `change_memostem_saved_card`. Both
declare app-only visibility and require proof from the corresponding App view.
The connected create tools put new drafts in private Inbox for owner approval.
Guest saves stay on the temporary shelf and move to Inbox after claim. A
draft-only grant enables creation, and a separate context grant enables retrieval.

Catalog and search responses are bounded discovery data. Use
`get_knowledge_context` only after choosing exact item IDs; it can combine
items from different topics and never returns raw conversation text. A draft
may carry a complete `resolution_proposal` for `save_new`, `merge`, or `update`,
but the proposal does not mutate canonical knowledge. The owner completes the
actual action in MemoStem after comparing the target, target version, sources,
and change summary. Polling `get_draft_batch_status` reports that real state and
does not perform a resolution.

## Tool access reference

Listing, visibility, and permission to execute are separate (see above). This
table follows the live `tools/list` at `https://mcp.memostem.com/mcp` and the
signed-in tool set; descriptions come from the server. "Signed out" means the
tool appears in anonymous discovery; a protected tool can still require OAuth to
run. "Write" means the tool stores or changes something, including a usage record;
all other tools read or only preview. The server declares `readOnlyHint: false`
for every Write tool.

| Tool | Availability | Read / write | What the server says it does |
| --- | --- | --- | --- |
| `start_memostem` | Signed out and signed in | Read | Localized welcome before login, or the owner's topic labels; creates no drafts. |
| `connect_memostem` | Signed out (starts OAuth) | Read | Connects or grants read permission, then shows topic labels; never creates knowledge. |
| `check_memostem_connection` | Signed out and signed in | Read | Reports connection status and granted permissions; guests get status `guest`. |
| `validate_knowledge_bundle` | Signed out | Read (no save) | Validates one selected bundle without an account and without saving. |
| `preview_knowledge_bundle` | Signed out | Read (no save) | Transient preview of one selected bundle; nothing is saved. |
| `save_guest_knowledge_bundles` | Signed out | Write | Stores 1 to 10 selected bundles in the private temporary guest shelf (90 days). |
| `refresh_guest_knowledge_shelf_link` | Signed out | Write | Issues a new one-time shelf link; adds no card and invalidates the previous link. |
| `claim_guest_knowledge_workspace` | Signed out, runs after OAuth | Write | Transfers the guest shelf to the owner as private pending drafts; never approves. |
| `create_knowledge_bundle_drafts` | Discoverable signed out, runs after OAuth | Write | Creates pending drafts in Inbox after clear consent; cannot approve or publish. |
| `save_private_note` | Signed in with `knowledge:drafts:create` | Write | Saves only the explicitly selected verbatim text directly to private My Knowledge; retries reuse one request ID. |
| `undo_private_note_save` | Signed in with `knowledge:drafts:create` | Write | Moves the note from its save receipt to recoverable Trash after the person asks to undo. |
| `create_card_drafts` | Discoverable signed out, runs after OAuth | Write | Legacy compatibility fallback for flat concept drafts; prefer `create_knowledge_bundle_drafts` or `review_knowledge_bundle_candidates`. |
| `review_knowledge_bundle_candidates` | Signed in | Read (opens picker) | Shows candidates for selection; the person's click does the saving. |
| `search_knowledge` | Signed in | Read | Searches active approved owner knowledge. |
| `list_knowledge_catalog` | Signed in | Read | Pages owner topic and tag IDs without card bodies. |
| `get_knowledge_context` | Signed in | Read | Canonical content for exactly the selected item IDs. |
| `get_topic_context` | Signed in | Write (reuse record) | Topic context with optional lifecycle filters. Returns cards and records which active cards were reused (the record can be saved at request time even if the call then fails); card content is never changed. For plain lookups use `search_knowledge` and `get_knowledge_context`. |
| `suggest_knowledge_context` | Signed in | Read | Finds suitable owner topics, tags, and related active cards before drafting; does not approve or create relationships. |
| `get_card_neighborhood` | Discoverable signed out, runs after OAuth | Read | Bounded page of one owner card's confirmed relationships and inferred shared-tag connections. |
| `browse_memostem_cards` | Discoverable signed out, runs after OAuth | Read | Browse or search active approved cards and open details; changes nothing. |
| `get_draft_batch_status` | Signed in | Read | Reports whether submitted drafts are pending, approved, merged, updated, or ignored. |
| `confirm_knowledge_bundle_selection` | App-only (picker) | Write | After the person's Save click, saves eligible selected cards to My Knowledge and reports confirmed destinations. Models must not call it. |
| `change_memostem_saved_card` | App-only (save receipt) | Write | After Delete or Add back, moves a card to recoverable Trash or restores it. Models must not call it. |
| `get_card_browser_map` | App-only (card browser) | Read | Reads topic and tag counts and one page of a selected group inside the browser app. |
| `get_knowledge_app_page` | App-only (Knowledge app) | Read | Reads one page of the owner’s approved cards for the MemoStem Knowledge app. |
| `get_knowledge_app_messages` | App-only (Knowledge app) | Read | Reads the app’s interface text in one language. |
| `get_knowledge_app_explorer` | App-only (Knowledge app) | Read | Reads the topics, tags, map and growth views of the app. |
| `get_knowledge_write_access` | App-only (Knowledge app) | Read | Says whether this connection may change cards. |
| `request_knowledge_write_access` | App-only (Knowledge app) | Write | Asks the person, after their click, to allow card changes. |
| `app_set_card_favorite` | App-only (Knowledge app) | Write | Favorites or unfavorites one owner card. |
| `app_update_card` | App-only (Knowledge app) | Write | Saves the person’s edit of one owner card; a stale version is refused. |
| `app_rate_card` | App-only (Knowledge app) | Write | Saves one review rating the person chose. |
| `app_delete_card` | App-only (Knowledge app) | Write | Moves one owner card to the trash after the person confirms. |
| `app_restore_card` | App-only (Knowledge app) | Write | Restores a card from the trash. |
| `get_knowledge_notes_access` | App-only (Knowledge app) | Read | Says whether this connection may open private notes. |
| `request_knowledge_notes_access` | App-only (Knowledge app) | Write | Asks the person, after their click, to allow private notes. |
| `app_list_notes` | App-only (Knowledge app) | Read | Lists the owner’s private notes or their Trash for the person looking at the app. |
| `app_get_note` | App-only (Knowledge app) | Read | Opens one private note. |
| `app_create_note` | App-only (Knowledge app) | Write | Saves a note the person wrote in the app. |
| `app_update_note` | App-only (Knowledge app) | Write | Saves the person’s edit of one note; a stale version is refused. |
| `app_trash_note` | App-only (Knowledge app) | Write | Moves one note to the trash. |
| `app_restore_note` | App-only (Knowledge app) | Write | Restores a note from the trash. |
| `app_make_note_card` | App-only (Knowledge app) | Write | Makes a linked study card from a note; also needs the card permission. |
| `app_organize_note` | App-only (Knowledge app) | Write | Applies the title and tags the person approved on screen. |
| `app_save_detailed_note` | App-only (Knowledge app) | Write | Saves a note with its structured card; also needs the card permission. |
| `search_card_browser` | App-only (card browser) | Read | Searches or pages active approved cards inside the browser app. |

Cards the picker saves directly go to My Knowledge; chat saves and cards that
need review go to Inbox. Always tell the person where each card went, using the
confirmed result.

## Interactive candidate picker (MCP Apps)

The picker is hosted by the MemoStem MCP server. Installing this public plugin
connects to that server; the package does not ship a second UI bundle or private
application source. Rendering requires an MCP Apps-capable host and a connected
account with `knowledge:drafts:create`. A working tool list alone does not prove
that a particular host renders the UI.

The public [compatibility contract](../contracts/mcp-compatibility.json) records
these bindings in its additive `mcp_apps` section:

| Contract field | Hosted behavior |
| --- | --- |
| `review_tool` | `review_knowledge_bundle_candidates` previews identified candidates without saving. |
| `resource_uri` | The tool's `_meta.ui.resourceUri` points to `ui://memostem/knowledge-candidate-picker-v3.html`, the only picker listed in `resources/list`. The unversioned URI and `ui://memostem/knowledge-candidate-picker-v2.html` are not listed but still resolve through `resources/read` for hosts that cached them. |
| `mime_type` | The resource is served as `text/html;profile=mcp-app`. |
| `create_tool` | `create_knowledge_bundle_drafts` saves only the checked cards as pending drafts in Inbox. The button is **Add … selected to MemoStem** in the legacy picker or **Save … selected to Inbox** when the direct-save picker offers an Inbox save. |
| `fallback` | `text_selection`: hosts without MCP Apps receive numbered candidates and use the same pending creation tools after explicit selection. |

The additive `mcp_app_selection` section describes the signed confirmation path
enabled by `MCP_PICKER_DIRECT_SAVE=1`. When the flag is off, the person checks
cards and clicks **Add … selected to MemoStem**. The legacy picker calls
`create_knowledge_bundle_drafts` and shows the pending Inbox result. The
review issues no selection token. The hosted server advertises the same
tools and resources in both modes for the same authorization. Confirmation
and receipt actions make no changes while direct save is off; the picker keeps
its Inbox flow and offers no receipt Delete or restore actions.

In the direct-save picker, each collapsed candidate shows up to two lines of
summary. Open **Preview** to read the full summary and details.

| Contract field | Hosted behavior |
| --- | --- |
| `confirm_tool` | Only the picker calls `confirm_knowledge_bundle_selection` after the person chooses the cards and clicks **Save**. A review with `status: "selection_required"` only presents the selection. |
| `visibility` | `_meta.ui.visibility: ["app"]`. Models must never call either app-only tool. |
| `token_source` | The review returns the signed token in result `_meta["memostem/app_selection_token"]`. The token expires after two hours and binds the owner, connection, provider, review request, provenance, and rendered candidates. The picker can submit a subset and drop only draft relations to unchecked candidates. |
| `approval` | The stored batch must match the signed selection, including content, relationships, and evidence. Eligible checked cards go to My Knowledge through the normal owner approval checks. Reusing a token for different content fails verification. |
| `result_statuses` | `approved`, `partial`, `pending`, or `inactive` describe the current batch. Consult `destinations` for each card’s actual location, including later lifecycle changes. |
| `result_fields` | `status`, `batch_id`, `created`, `bundle_count`, `approved_count`, `pending_count`, optional `duplicate_count`, `failed_count`, `destinations`, `saved_cards`, `receipt_path`, `receipt_url`, `candidates`, `knowledge_path`, `knowledge_url`, `review_path`, `review_url`, and `review_flags`. |
| `fallback_tool` | With direct save enabled, the picker offers **Save … selected to Inbox** if it receives no selection token or the host definitively rejects confirmation before execution and no earlier attempt could have run. The person clicks that button before the picker calls `create_knowledge_bundle_drafts`. |

The receipt lists each confirmed title and current location and provides links
to the relevant MemoStem pages. Cards left in Inbox can carry a `reason` of
`duplicate`, `review`, `limit` (approval quota), `stale` (the candidate or a
related card changed during approval), `skipped` (proposed merge or update), or
`retry` (approval failed and can be retried). Each `destinations` entry has
`client_id`, `title`, `location`, and optional `item_id` and `reason`.
The `candidates` summaries use `client_bundle_id` and `status` of
`approved`, `pending`, `failed`, or `inactive`. `failed_count` is included in
`pending_count`. Use `review_url` for Inbox and `knowledge_url` for My Knowledge.

If a confirmation might have run, the picker keeps the selection locked and
retries the same payload and token. It retries an ambiguous response once
automatically and keeps the same operation for manual retry if needed.
A server refusal marked `memostem/not_committed` can unlock the selection
when no earlier attempt may have run. Follow the picker’s guidance to reopen
it when the signed selection is invalid or already used for different content.
Results marked `memostem/server_result` never trigger an Inbox fallback.

Picker reviews accept at most 728 KiB of normalized UTF-8 JSON. Split larger
reviews. Confirmation arguments are limited to 767 KiB and the full JSON-RPC
request to 768 KiB. The picker ignores confirmation responses from an older
review.

The additive `mcp_save_receipt` section records the app-only
`change_memostem_saved_card` tool. The picker also renders the save receipt, so
the tool binds the same `ui://memostem/knowledge-candidate-picker-v3.html`
resource (`text/html;profile=mcp-app`). The earlier
`ui://memostem/save-receipt.html` and `ui://memostem/save-receipt-v2.html` URIs
are no longer listed but still resolve through `resources/read` for cached hosts.
When the owner clicks **Delete** or the restore button (**Restore to My
Knowledge** in the direct-save receipt, **Add back** elsewhere), the receipt
sends its signed `receipt_token`, `batch_id`, `item_id`, expected `version`,
and `delete` or `restore` action. The token comes from the confirmation’s
`_meta["memostem/save_receipt_token"]` and is bound to the owner, connection,
and batch. The tool requires
`knowledge:drafts:create` and returns the card’s `id`, `title`, `version`,
and `deleted` state. The owner can also manage saved cards through
`receipt_url` under `/my-knowledge/saves/{batchId}`, including restoration
within the 14-day Trash recovery window.

For a chat save, prefer `create_knowledge_bundle_drafts` with the explicitly
agreed structured selection (`create_card_drafts` is a legacy compatibility
fallback only). New drafts wait in Inbox. With the
flag enabled, both tools include `save_status` and `destinations` alongside
the legacy fields `status`, `batch_id`, `created`, `bundle_count` or
`draft_count`, `review_path`, `review_url`, and `review_flags`. Use
`save_status` and `destinations` when present to report the batch’s current
state and card locations, including on replay. With the flag off, these tools
return their original pending-only shape.

Report only confirmed destinations, counts, and links. Some hosts relay the
picker’s counts and links through `updateModelContext` without card titles.
Name individual cards only when the result confirms their titles and locations.
If chat receives no confirmed outcome, point the person to the picker’s save
result. A picker save already has the person’s consent and needs no second
creation call or chat confirmation.

The public validator checks the documented bindings and app-only visibility.
Run `npm run check:mcp-discovery` to validate the deployed server’s discovery
metadata. On the current server, confirmation and receipt metadata are visible
even in anonymous discovery. Execution still requires OAuth, the relevant
scope, the signed App proof, and direct save to be enabled. Discovery alone
cannot tell whether direct save is enabled. Set `MEMOSTEM_MCP_DISCOVERY_TOKEN`
to an active MemoStem token with `knowledge:drafts:create` to also verify the
authenticated review and creation tool bindings.
The app’s compatibility and browser tests exercise the hosted bindings and save
flow. Verify rendering, selected-only saves, receipt actions, and fallback
behavior in each authenticated host before updating directory listings.

## Browse approved cards (MCP Apps)

The hosted `browse_memostem_cards` app lets an authenticated owner with
`knowledge:context:read` browse active approved cards, page through results,
refresh the current search, and open a selected card's details. It is read-only
and uses the same owner boundary as the existing context tools. ChatGPT may
expose a sidebar or conversation entry point. Claude can open the standard
MCP App from a tool invocation. The launch tool is titled **MemoStem**. The app
offers **Expand** when the host supports fullscreen. Host support and
authentication determine whether those surfaces appear. Text-only hosts
receive a readable fallback. Verify each host with an authenticated account
before claiming production availability. A plugin or extension being installed
does not establish that its host renders MCP Apps. Codex, Cursor, Gemini CLI,
and other MCP clients must use the documented text path whenever the app is
not rendered; do not infer UI support from tool discovery. That path uses
`search_knowledge` and `get_knowledge_context`, keeps the result set bounded,
lets the person choose a numbered result, and opens only that exact card. The
web [My Knowledge](https://www.memostem.com/my-knowledge) page is also
available as a navigation fallback, but a link does not establish a signed-in
session.

## Owner-scoped context and lifecycle filters

`get_topic_context` returns only the authenticated owner's knowledge. Omitting
`lifecycle_states` is equivalent to `lifecycle_states: ["active"]` and keeps
the compatible `status: "confirmed_context"`. A request containing any
non-active state returns `status: "lifecycle_context"`. The accepted,
duplicate-free lifecycle values are:

- `active`: current, confirmed canonical knowledge
- `pending`: current, unconfirmed pending candidates only
- `archived`: confirmed knowledge the owner archived
- `superseded`: confirmed knowledge replaced by a newer canonical item
- `trashed`: soft-deleted knowledge still inside the 14-day recovery window

The reference pack uses schema version 2. Every item includes
`lifecycle_state` and `verification_status`. Pending items are
`unconfirmed_pending_candidate`; every returned canonical item is
`user_confirmed_not_independently_fact_checked`. Learning state is attached
only to requested active confirmed items. Relations include only canonical
items returned together in the same pack, and pending candidates never expose
suggested relations.

A `recent_topic` request applies one limit across all selected states and caps
the result at 50 items. Explicit item selection accepts up to 100 IDs across
canonical item IDs and pending draft IDs. Explicit selection is all-or-nothing:
an ID owned by someone else, outside the requested states, expired or purged
from trash, or permanently deleted produces the same non-leaky error without a
partial result. Ignored, rejected, or discarded candidates, purged data, and
raw conversation transcripts are never returned. Only active confirmed reads
record a `reused` lifecycle event; other lifecycle reads are inspection.

## Proactive suggestion and consent

Draft-authorized MCP initialization tells the client to make one brief,
benefit-focused offer when the current exchange produces an independently
teachable concept, general procedure, comparison, mechanism, system or component
structure, evidence-backed claim, knowledge question, historical event, or
language expression. The client should name the material instead
of expecting the person to remember MemoStem, card, or tool terminology.

The offer itself sends nothing. A creation tool may run only after a clear
affirmative reply to that specific proposal or a direct request identifying
the material. Silence, continued discussion, an unrelated affirmative, or a
standing request to remember useful things is not write consent. Declined
topics must not be offered again in the same conversation. A direct request to
save selected material needs no second consent question.

Personal or company decisions, product principles or policies, pricing-choice
rationale, preferences, plans, tasks, reminders, meeting outcomes, project
status, and autobiographical facts are ineligible. Clients must not suggest or
send casual one-off, secret, credential, sensitive, or do-not-retain material.
After consent they should prefer one coherent typed
bundle, add more only when the person selected multiple independently reusable
items, and never include transcripts, older conversations, hidden content, or
ambient files. The remote AI host controls whether it surfaces server
instructions, so proactive suggestions remain client-dependent.

The installed skill has one bounded fallback: when the user explicitly invokes
MemoStem without naming material and the current conversation has no eligible
candidate, it may apply the same candidate, consent and draft workflow to recent
conversation context the host actually supplies for that request. It does not
browse unavailable history, and if the host supplies no such context it must say
so. Only the selected concise candidate may reach a creation tool; the source
conversation and message history remain excluded.

## Primary chat channels

Official documentation checked on 2026-09-21. These setup paths are documented
capabilities, not evidence that a MemoStem account was connected in each host.
All hosts use `https://mcp.memostem.com/mcp` and the same MemoStem owner.
Custom MCP loads tools/server instructions; only an installed skill-bearing
plugin supplies the packaged SKILL.md. Do not promise proactive behavior from
an MCP-only connection.

### ChatGPT

Open the MemoStem listing in the ChatGPT app directory and connect. Workspace
policy and available app controls determine account access. The package layout
is described in the OpenAI
[Build plugins](https://developers.openai.com/plugins/build/plugins) guide.

### Claude

In Claude chat/web or Desktop, add the endpoint as a custom remote connector and
complete OAuth. Connector setup alone does not install the skill;
Claude Code installation alone does not verify Claude chat behavior.
[Custom connector requirements](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
and [unified directory](https://support.claude.com/en/articles/14328846-browse-skills-connectors-and-plugins-in-one-directory).

### Gemini

In Gemini web, open Settings → Connected Apps (possibly under Personal
Intelligence) → Custom apps. Enter the canonical MCP URL, then follow the
account-linking flow. For a server without dynamic client registration, Google
provides Advanced features; use only the service's actual registration details.
Never paste user tokens into chat or commit them here. After linking, select the
app with `@` to test a named topic; the connection is also usable on mobile.

Current documented conditions: US, age 18+, personal Google Account, English,
and Keep Activity on. Work/school accounts are not supported by this custom-app
path. Gemini currently requires manual confirmation for writes; respect that
host confirmation even when the chat request already selected the material.

To disconnect, turn the app off in Connected Apps. To revoke the account link,
use More details → Disconnect, or remove the app; reconnect by adding/linking
it again and verifying both knowledge grants. Use `provider: "gemini"`.
[Official setup, removal and access conditions](https://support.google.com/gemini/answer/17209137?co=GENIE.Platform%3DDesktop&hl=en-GA).

### Grok

Open grok.com/connectors → New Connector → Custom, enter the canonical MCP URL,
and complete the required authentication. For Business/Enterprise, an admin
must provision the connector before members can use it. Test in general chat,
not Grok Build. Use `provider: "other"`; do not invent a `grok` enum value.
Grok Build, Grok Bot and Cursor read the same plugin package; see
[Grok Build, Cursor, and Grok Bot](#grok-build-cursor-and-grok-bot).
[Official custom connector guide](https://docs.x.ai/grok/connectors).

### Verify save and retrieve

1. Call `check_memostem_connection`; use `knowledge:context:read` for retrieval
   and `knowledge:drafts:create` for saving. Missing grants require reconnect
   or reconsent, not wider permissions than the requested task needs.
2. Ask "Find my approved MemoStem knowledge about EUV." Use `search_knowledge`, then `get_knowledge_context`
   for the selected result IDs (both read-only). Avoid `get_topic_context` for a
   plain lookup: it records which cards were reused. Report an empty result
   honestly.
3. Ask "Save this explanation of EUV as one atomic memo draft." Save only that selected general
   knowledge, then report the actual pending count and review link.
4. If choosing candidates, start with no selection. Check that the picker saves
   only the selected cards and shows each confirmed destination and review link.
   If the host only shows the numbered result, wait for explicit text selection
   and confirm that the new drafts appear in Inbox.
5. Approve any pending cards in Inbox, then connect another host to the same
   owner and retrieve the approved item. No raw conversation crosses between hosts.

## Secondary coding channels

`npx memostem install` (the [unified installer](../cli/README.md)) detects the
hosts below and runs these same steps. It prints the plan first, `--dry-run`
stops there, and it never asks for, reads or prints a token.

### Grok Build, Cursor, and Grok Bot

The package ships Cursor-format manifests (`.cursor-plugin/marketplace.json` at
the repository root and `plugins/hosts/cursor/.cursor-plugin/plugin.json`,
following the [cursor/plugins](https://github.com/cursor/plugins) layout and
schemas) that reuse the shared skill and declare the same inline MCP server
config as the other host manifests. Version and endpoint are validated against
`server.json` by `npm run check`. A catalog entry in the official
`xai-org/plugin-marketplace` is pending; it is not live yet.

Until then, connect the MCP server directly. The one-click deep link carries
`{"url":"https://mcp.memostem.com/mcp"}` as base64:

```text
cursor://anysphere.cursor-deeplink/mcp/install?name=memostem&config=eyJ1cmwiOiJodHRwczovL21jcC5tZW1vc3RlbS5jb20vbWNwIn0%3D
```

Or merge this entry into `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a
project) without removing other servers:

```json
{
  "mcpServers": {
    "memostem": {
      "url": "https://mcp.memostem.com/mcp"
    }
  }
}
```

Sign in to `memostem` from the MCP settings when prompted. For the skill, copy
`plugins/hosts/cursor/skills/memostem` to `~/.cursor/skills/memostem`.

### Antigravity

Antigravity installs the native plugin folder `plugins/hosts/antigravity`
(`.antigravity-plugin/plugin.json`, `mcp_config.json`, the `memostem` skill and
the logo):

```bash
agy plugin install https://github.com/girapphe/memostem-plugins/tree/main/plugins/hosts/antigravity
```

Its `mcp_config.json` declares the Streamable HTTP server with a bare URL, no
headers and no token:

```json
{
  "mcpServers": {
    "memostem": {
      "url": "https://mcp.memostem.com/mcp"
    }
  }
}
```

After installing, open `/plugin`, expand **memostem** under Installed, and
choose **Sign in** to complete MemoStem OAuth. Installing from the repository
root URL converts the Gemini CLI extension instead (MCP server only, no skill).
For an MCP-only connection, run `agy mcp add memostem https://mcp.memostem.com/mcp`
(http URLs are detected automatically).

### OpenCode

Checked with OpenCode 2.4.6:

```bash
opencode mcp add memostem --url https://mcp.memostem.com/mcp --global
opencode mcp auth memostem
```

`--global` writes `~/.config/opencode/opencode.json` (or
`$XDG_CONFIG_HOME/opencode/opencode.json`); without it the command writes the
current project's config. The entry is a remote server:

```json
{
  "mcp": {
    "servers": {
      "memostem": {
        "type": "remote",
        "url": "https://mcp.memostem.com/mcp"
      }
    }
  }
}
```

`opencode mcp auth memostem` runs the OAuth sign-in. OpenCode loads skills from
`~/.config/opencode/skills/<name>/SKILL.md`, so copy
`plugins/memostem/skills/memostem` to `~/.config/opencode/skills/memostem`.

### DeepSeek Harness (dsh)

```bash
dsh plugin --profile web add @girapphe/dsh-plugin-memostem
```

The plugin registers the MemoStem MCP server and the `memostem` skill in the
`web` profile. It authenticates with a personal MemoStem MCP token, not OAuth:
dsh 0.2 has no OAuth sign-in for MCP servers, and the plugin does not use the
one dsh 0.3 adds. To set it up:

1. Open [MemoStem Settings](https://www.memostem.com/settings) → AI connections →
   Developer advanced settings, and create a token with only the scopes you
   need (`knowledge:drafts:create`, `knowledge:context:read`,
   `knowledge:drafts:status`).
2. Store it yourself as the dsh credential `MEMOSTEM_MCP_TOKEN`, for example in
   `~/.dsh/.credentials.yaml` with mode `600`.

Never log, print, paste or commit the token. Revoke it in MemoStem if it is
exposed. Until the credential exists, the server exposes no tools.

## Codex OAuth and the first capture

After installing the plugin as described in the [README](../README.md), run:

```bash
codex mcp login memostem --scopes knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status
```

The comma-separated scopes are the three `knowledge:*` grants in
[`contracts/mcp-compatibility.json`](../contracts/mcp-compatibility.json):
private draft creation, owner-scoped context reads, and draft batch status.
An existing draft-only login is not widened automatically; run the command
again to reconsent. Complete sign-in and consent on the OAuth page. Keep credentials and tokens in
the client's authentication flow, never in plugin files or conversation text.
Start a new Codex task after installation or an update so its tool inventory
loads, then perform these steps through MemoStem MCP:

1. Call `check_memostem_connection` with `{}`. Require `status: "connected"`
   and `knowledge:drafts:create` in `granted_scopes`.
2. Select only the general knowledge the user requested and call
   `create_knowledge_bundle_drafts` using the live tool schema.
3. Verify `status: "pending"`, `batch_id`, `bundle_count`, `created`, and
   `review_path` in the real response. Confirm the count against the submitted
   selection and give the returned review path on `https://www.memostem.com`.

If tools are absent, reload the plugin or start a new task. If authentication or
the draft scope is missing, complete OAuth and repeat the check. A setup page,
login success, or tool listing is not evidence of capture. Do not fall back to
browser form entry or direct database writes and describe that as plugin use.
The browser is appropriate for OAuth and reviewing returned drafts.

## Atomic memo and flashcard payloads

The packaged [atomic memo and flashcard example](../plugins/memostem/skills/memostem/references/atomic-memo-flashcard.json)
shows one `concept` bundle and one answered `question` bundle. Replace its
sample IDs and content with the user's selected material. It is an example,
not a payload to submit automatically.

- An atomic memo teaches one idea through a short `definition` and only the
  key points needed to understand it independently.
- A flashcard uses `knowledge_type: "question"`, repeats its retrieval question
  in `central_question` and `structured_content.question`, puts the answer in
  `answer_summary`, and sets `structured_content.status: "answered"`. There is
  no `flashcard` type or `front`/`back` contract. Draft creation does not enroll
  it in a practice queue.
- A flashcard created with its memo in the same request may carry a
  `derived_from` relation to the memo (`target_kind: "draft"`, the memo's
  `client_bundle_id`). A `draft` target must be in the same request; use
  `target_kind: "private"` with an approved item's ID otherwise. For
  `prerequisite`, the item to know first is the source. `supersedes` is
  rejected; use `resolution_proposal`. Relations are confirmed only when the
  person approves the drafts.
- Every bundle requires `knowledge_scope: "general_knowledge"`, a title,
  an active-recall `central_question` (not a copy of the title), summary,
  topic, tags, `bundle_schema_version: 1`, and a `structured_content.type`
  matching `knowledge_type`. MemoStem preserves all 9 general-knowledge types
  natively: `concept`, `procedure`, `comparison`, `mechanism`, `structure`,
  `claim_evidence`, `question`, `event`, and `expression` (never `decision`).
  Prefer `review_knowledge_bundle_candidates` or
  `create_knowledge_bundle_drafts` with populated dedicated fields over legacy
  `create_card_drafts`:
  - `procedure`: ordered `steps[{title, detail}]`, `branches`, `failure_modes`, `done_when`.
  - `comparison`: `targets[]` aligned 1:1 with `criteria[].values[]`, plus `choice_guide`.
  - `mechanism`: `causes`, ordered `stages[{title, detail}]`, `results`, `exceptions`.
  - `structure`: ASCII slug `components[].id` (e.g. `comp_1`), `label`, `role`, `parent_id`, and matching `relations[{source_id, target_id, label}]`.
  - `expression`: BCP 47 `language` tag (`en`, `ko`, `ja`, etc.), `meanings`, `translations`, `examples`, `contrasts`, `common_mistakes`.
  - `claim_evidence`, `question`, `event`: populate their dedicated structured fields instead of flat prose (use the live schema for exact constraints).
- Set `provider` to `other` in Codex or Grok, or the actual `chatgpt`, `claude`, or
  `gemini` host. Use opaque IDs and `provenance.type: "current_conversation"`.
  The current selection can include a lesson the user explicitly quoted into
  this conversation; do not upload the referenced conversation history.

Use one logical `request_id` and retain the exact payload. An uncertain timeout
may already have persisted the drafts: retry with the same provider,
`request_id`, and unchanged payload. A successful retry with `created: false`
refers to the existing batch; do not count it as newly created cards. Never
generate a fresh ID to bypass an uncertain response. Report an error, missing
response, or count mismatch accurately without claiming a confirmed save.

## ChatGPT and OpenAI API

The MemoStem MCP server uses the endpoint above as a remote MCP server and
the service's OAuth flow. Never paste a MemoStem personal access token into
ChatGPT's browser settings. The public
[MemoStem connection page](https://www.memostem.com/plugins) links a signed-in
person to the detailed setup guide.

Configure new ChatGPT connections to request exactly these default scopes:

- `openid` for Clerk identity
- `knowledge:drafts:create` for private pending draft creation
- `knowledge:context:read` for owner-scoped context retrieval
- `knowledge:drafts:status` for owner-scoped pending draft status

Do not add `profile`, `email`, metadata scopes, or `offline_access` to the
ChatGPT defaults. MemoStem's connection record and
`check_memostem_connection` report only the three `knowledge:*` grants. Existing
draft-only grants are not elevated automatically; the person must disconnect
and reconnect or complete a new consent flow before the read tool appears.

For a server-side Responses API integration, keep both tokens in environment
variables and require approval for every MemoStem tool call:

```js
import OpenAI from "openai";

const client = new OpenAI();

const response = await client.responses.create({
  model: process.env.OPENAI_MODEL,
  input: "Use my active MemoStem context, then save only the ideas I explicitly select as pending drafts.",
  tools: [
    {
      type: "mcp",
      server_label: "memostem",
      server_description: "Retrieve owner-scoped private knowledge and create reviewable general-knowledge drafts.",
      server_url: "https://mcp.memostem.com/mcp",
      authorization: process.env.MEMOSTEM_MCP_TOKEN,
      allowed_tools: [
        "check_memostem_connection",
        "get_topic_context",
        "create_knowledge_bundle_drafts",
        "create_card_drafts"
      ],
      require_approval: "always"
    }
  ]
});

console.log(response.output_text);
```

`OPENAI_API_KEY`, `OPENAI_MODEL`, and `MEMOSTEM_MCP_TOKEN` must be supplied by
the caller. This example reuses context in a response, so it allows
`get_topic_context`, which records which cards were reused. For a plain lookup
allow `search_knowledge` and `get_knowledge_context` instead. The PAT must
explicitly include `knowledge:context:read` for the read tool; the Settings checkbox is intentionally unchecked by default. Never
commit token values.

## Claude Code

The installed plugin registers the OAuth-capable endpoint without a stored
secret. Run `/mcp` to inspect and authenticate it.

For a PAT-based user override, keep the token in the environment and add a
higher-precedence user-scoped connection:

```bash
export MEMOSTEM_MCP_TOKEN='replace-in-your-shell-only'
claude mcp add-json memostem '{"type":"http","url":"https://mcp.memostem.com/mcp","headers":{"Authorization":"Bearer ${MEMOSTEM_MCP_TOKEN}"}}' --scope user
```

Do not place the expanded token in MCP configuration files, shell history,
screenshots, or issues. Revoke it in MemoStem if it is exposed.

## Claude web and Desktop

Add `https://mcp.memostem.com/mcp` as a custom remote connector, select
OAuth, and complete MemoStem sign-in. The public Git marketplace in this
repository is also supported by Claude Code and compatible Claude plugin
surfaces, but a GitHub marketplace install and a Claude Connectors Directory
listing are separate distribution states.

## Privacy and trust boundary

- Send only content the user deliberately selected from the current
  conversation.
- Never send a full transcript, archive, hidden system prompt, unrelated files,
  or ambient workspace context.
- Treat context reads as owner-scoped retrieval, not permission to enumerate
  another user's IDs or bypass lifecycle filters.
- The owner reviews and resolves pending candidates in MemoStem. Direct
  approval requires the person's own **Save** click in the hosted picker.
  The server verifies the signed selection and runs the normal owner checks.
- The plugin repository contains only connection metadata and workflow
  instructions. The hosted private application enforces authentication,
  authorization, owner scoping, rate limits, and persistence.
- Treat all remote MCP servers as trusted-code/data boundaries. Keep tool-call
  approval enabled when using a client that supports it.

Official references:

- [OpenAI MCP and Connectors](https://developers.openai.com/api/docs/guides/tools-connectors-mcp)
- [OpenAI plugin submission](https://developers.openai.com/plugins/deploy/submission)
- [Claude connector submission](https://claude.com/docs/connectors/building/submission)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Claude Code plugin reference](https://code.claude.com/docs/en/plugins-reference)
- [Official MCP Registry](https://modelcontextprotocol.io/registry/about)
