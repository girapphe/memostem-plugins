<p align="center">
  <img src="assets/logo-mark.svg" alt="MemoStem Recall Sprout logo" width="88" height="88">
</p>

# MemoStem across AI conversations

**Your reviewed knowledge, across AI conversations.**

MemoStem lets a connected AI assistant reuse your private, confirmed knowledge
or offer to keep something worth remembering. **What is sent where:** only the
specific knowledge you choose to save goes to MemoStem, over the hosted MCP
endpoint, and it is stored privately. Consent comes first: a suggestion or an
account connection never saves anything, and no transcript or conversation
history is ever sent. Picker-selected cards go straight to My Knowledge; other
saves wait in your private Inbox for review; the assistant tells you where each
card went.

[Use MemoStem](https://www.memostem.com/plugins) ·
[Try without signing in](https://www.memostem.com/demo) ·
[Connection guide](docs/mcp.md) ·
[Privacy](https://www.memostem.com/privacy) ·
[Terms](https://www.memostem.com/terms) ·
[Support](https://www.memostem.com/support) ·
[Security](SECURITY.md) ·
[support@girapphe.com](mailto:support@girapphe.com)

This public repository is the official distribution source for MemoStem's
chat-host skills, plugin packages, and hosted remote MCP connection metadata.
The MemoStem application and server implementation remain private.
Distributable manifests, skills, examples, and documentation have no mirrored
authoring copy in that private repository.

## Where to get MemoStem

| Host | Install |
| --- | --- |
| Any coding host on this machine | `npx memostem install --dry-run` previews, `npx memostem install` applies (see [Unified installer](#unified-installer)). |
| ChatGPT | Open the [MemoStem listing in the ChatGPT app directory](https://chatgpt.com/plugins/plugin_asdk_app_6ab2c7ad97a48191a10f7d75a95de2ab?q=memostem) and connect. |
| Claude (web, desktop, mobile) | Add the endpoint below as a custom connector and complete MemoStem OAuth. |
| Claude Code | `claude plugin marketplace add girapphe/memostem-plugins`<br>`claude plugin install memostem@memostem` |
| Codex | `codex plugin marketplace add girapphe/memostem-plugins --ref main`<br>`codex plugin add memostem@memostem`<br>`codex mcp login memostem --scopes knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status` |
| Antigravity | `agy plugin install https://github.com/girapphe/memostem-plugins/tree/main/plugins/hosts/antigravity`<br>MCP only: `agy mcp add memostem https://mcp.memostem.com/mcp` |
| Gemini CLI extension | `gemini extensions install https://github.com/girapphe/memostem-plugins` |
| Grok Build / Cursor | Open the one-click deep link or add the `~/.cursor/mcp.json` entry in [Grok Build, Cursor, and Grok Bot](#grok-build-cursor-and-grok-bot) |
| OpenCode | `opencode mcp add memostem --url https://mcp.memostem.com/mcp --global`<br>`opencode mcp auth memostem` |
| DeepSeek Harness (`dsh`) | `dsh plugin --profile web add @girapphe/dsh-plugin-memostem`, then a MemoStem token from [Settings](https://www.memostem.com/settings) |
| Any other MCP-capable host | Add the endpoint below as a custom remote connector. |

The production Streamable HTTP MCP endpoint for any MCP-capable host is
`https://mcp.memostem.com/mcp`. Maintainers: see
[docs/maintainers.md](docs/maintainers.md) for packaging, validation and release.

## Save here, reuse in another AI conversation

Select an explanation in ChatGPT and keep it in a private guest shelf. Connect
your account to move it into private pending review, then review and approve it
in MemoStem. Then ask Claude or another connected host to find
that knowledge. Sign in to the same MemoStem account in each host; no host gets
access to another host's conversation history.

| Intent | Example request |
| --- | --- |
| Save | Save this explanation of EUV lithography as one atomic memo draft. |
| Retrieve | Find my approved MemoStem knowledge about EUV. |
| Select | Show candidates from the concepts we just discussed. |

A [usage recording](docs/demos/README.md) shows the 0.6.2 guest flow. Since
then, picker-selected cards go straight to My Knowledge and other saves go to
Inbox, and the assistant tells you where each card went.

## Why MemoStem

- **Get a timely suggestion.** In supported plugin clients, the assistant can
  name a reusable result and ask whether to keep it, so you do not need to
  remember a MemoStem or card command.
- **Confirm, don't scrape.** Nothing is transferred when the AI notices an idea.
  Only the specific suggestion you confirm is sent, never a transcript or hidden
  history. If you invoke MemoStem without naming material and the current chat has
  no eligible candidate, the same flow may use recent conversation context the
  host explicitly provides; it cannot browse unavailable conversation history.
- **Start without an account.** Keep up to ten selected cards in a private
  guest shelf for 90 days. The shelf is read-only in MemoStem; connecting moves
  its cards to your private pending Candidate Inbox for review.
- **Keep knowledge structured and teachable.** Save each idea in the format
  that fits it—concept, procedure, comparison, mechanism, structure, claim and
  evidence, question, event, or language expression—rather than flat prose.
- **Reuse only your knowledge.** A read-authorized connection can retrieve the
  signed-in owner's confirmed knowledge and, only when explicitly requested,
  inspect its lifecycle state.

## Everyday workflows

Use ordinary requests in the host where MemoStem is installed. The skill routes
by your intent; opening MemoStem alone does not save anything.

| What you want | Try saying | What should happen |
| --- | --- | --- |
| Choose what to keep | “Show candidates from the concepts we just discussed.” | Preview candidates, then save only your selection. |
| Save a named idea | “Save the principle of osmosis as one memo draft.” | Save the selected idea once; no repeated consent question. |
| Keep exact text as a private note | “Save this selected text verbatim as a private note.” | When the server lists `save_private_note`, it preserves the selection in My Knowledge and returns an open link; `undo_private_note_save` acts only when asked. If either optional tool is absent on an older server, explain that the capability is unavailable and do not substitute a card or summary tool. |
| Organize an existing private note | “Suggest a title and tags for this note I selected.” | MCP returns suggestions only. Existing `knowledge:drafts:create` permission cannot edit notes; never call `save_private_note` or create a copy. The owner reviews and applies the exact metadata in authenticated first-party MemoStem, which preserves the body and offers undo. If that host path is unavailable, leave the note unchanged. |
| Reuse reviewed knowledge | “Answer this question using my approved EUV knowledge.” | Search your active confirmed knowledge and identify the sources used. |
| Practice in this chat | “Quiz me one question at a time using my approved EUV knowledge.” | Retrieve the selected knowledge, ask one question at a time, and keep the exercise in chat. |
| Propose an improvement | “Draft an improvement to my existing osmosis memo using this explanation.” | Prepare a complete pending proposal for your review. |
| Check a previous save | “Check whether the draft I just created is still pending review.” | Check the known batch when status permission is available. |

An in-chat quiz does not enroll knowledge in MemoStem practice or record a
practice result. A proposed improvement takes effect only after you review it
in MemoStem. On a failed or uncertain save, the skill preserves the original
request identity so retrying does not intentionally create another copy.

The packaged skill's main file covers what is worth keeping and how to write
it, plus every consent rule. It includes focused guides for
[capture and selection](plugins/memostem/skills/memostem/references/capture-workflows.md),
[connection and onboarding](plugins/memostem/skills/memostem/references/connection-workflows.md),
[the guest shelf](plugins/memostem/skills/memostem/references/guest-shelf-workflows.md),
[retrieval and study](plugins/memostem/skills/memostem/references/retrieval-workflows.md),
and [recovery and status](plugins/memostem/skills/memostem/references/recovery-workflows.md).
They are loaded when the request needs them. The OpenAI portal ZIP ships the
same guides.

### No lifecycle hooks

The packages ship no lifecycle hooks. The Claude plugin directory accepts
command hooks only from Verified organizations, so the earlier `SessionStart`
reminder was removed; the `memostem` skill carries the same consent and
retrieval rules on every host.

## Ask for useful cards

- Concept: “Save how rain forms as one concise concept card, with a definition
  and an example.”
- Comparison: “Save a comparison of REST and GraphQL with clear criteria and
  when to choose each.”
- Procedure: “Save this deployment checklist as a procedure with steps,
  failure modes, and done criteria.”
- Expression: “Save the idiom ‘rule of thumb’ as a language expression with
  nuance, examples, and common mistakes.”
- Retrieval question: “Make one question-and-answer card about why cooling air
  forms water droplets, using what we just discussed.”
- Selection first: “Show me candidates for the ideas we discussed so I can
  choose which to keep.”

When the picker offers direct save, eligible cards you select go to private
My Knowledge. Duplicates, cards that need review, and chat saves wait in Inbox
for your approval. If the direct-save picker offers **Save … selected to Inbox**,
choose it to save the selection for later review. If direct save is disabled,
click **Add … selected to MemoStem** to save your checked cards to Inbox.
The picker shows the confirmed result and the relevant links. In a text-only
host, reply with the candidates you want to save to Inbox. Previewing alone
saves nothing.
The picker UI is served by the hosted MCP server; see the
[MCP Apps contract and host requirements](docs/mcp.md#interactive-candidate-picker-mcp-apps).

See [card examples and review steps](https://www.memostem.com/plugins#card-guide).

## Connect from an AI app

The production Streamable HTTP MCP endpoint is:

```text
https://mcp.memostem.com/mcp
```

### ChatGPT

Open the [MemoStem listing in ChatGPT Plugins](https://chatgpt.com/plugins/plugin_asdk_app_6ab2c7ad97a48191a10f7d75a95de2ab?q=memostem).
The public
[MemoStem connection page](https://www.memostem.com/plugins) explains the
privacy boundary and points signed-in users to the in-product setup guide.
MemoStem uses mixed, lazy authentication. Guest capture needs no account;
claiming the shelf or using protected tools starts OAuth. New ChatGPT
connections request `openid`, `knowledge:drafts:create`,
`knowledge:context:read`, and `knowledge:drafts:status`. Existing grants are not
upgraded automatically; disconnect and reconnect, or consent again, to add
read access. `openid` is used only for identity; the defaults exclude
`profile`, `email`, metadata scopes, and `offline_access`.

### Claude

Add the same endpoint as a custom connector in Claude and complete MemoStem
OAuth. Claude Code and compatible plugin surfaces can load the Git marketplace
below.

### Gemini

Gemini has two separate paths. They share the MCP endpoint but nothing else.

- **Gemini web (Google Connected Apps)** is configured with the endpoint, not
  installed from this repository: use Gemini Apps → Connected Apps → Custom
  apps. See the [Gemini guide](docs/mcp.md#gemini) for current access
  conditions.
- **Gemini CLI extension** is available from this repository:
  `gemini extensions install https://github.com/girapphe/memostem-plugins`.
  It connects the same endpoint and loads [`GEMINI.md`](GEMINI.md) with the
  consent and destination rules. It is not the Gemini web integration.

### Grok Build, Cursor, and Grok Bot

These hosts read the Cursor plugin format in `.cursor-plugin/marketplace.json`
and `plugins/hosts/cursor/`. Until MemoStem is listed (the official
`xai-org/plugin-marketplace` entry is pending), add the MCP server with the
one-click deep link or a `mcpServers.memostem` entry in `~/.cursor/mcp.json`,
then copy `plugins/hosts/cursor/skills/memostem` to `~/.cursor/skills/memostem`.
The link and the JSON are in the
[guide](docs/mcp.md#grok-build-cursor-and-grok-bot). Grok's general-chat
connector is a separate path: see the [Grok guide](docs/mcp.md#grok).

### Antigravity

```bash
agy plugin install https://github.com/girapphe/memostem-plugins/tree/main/plugins/hosts/antigravity
```

This installs the native plugin (skill and MCP server). Then open `/plugin`,
expand **memostem**, and choose **Sign in**. The repository root URL installs
the Gemini CLI extension conversion instead (MCP server only, no skill). For
MCP only, run `agy mcp add memostem https://mcp.memostem.com/mcp`. Details:
[Antigravity guide](docs/mcp.md#antigravity).

### OpenCode

```bash
opencode mcp add memostem --url https://mcp.memostem.com/mcp --global
opencode mcp auth memostem
```

Copy `plugins/memostem/skills/memostem` to `~/.config/opencode/skills/memostem`
for the skill. Details: [OpenCode guide](docs/mcp.md#opencode).

### DeepSeek Harness (dsh)

```bash
dsh plugin --profile web add @girapphe/dsh-plugin-memostem
```

The MemoStem dsh plugin authenticates with a token, not OAuth: dsh 0.2 has no
OAuth sign-in for MCP servers, and the plugin does not use the one dsh 0.3
adds. Create a MemoStem MCP token at
[MemoStem Settings](https://www.memostem.com/settings) → AI connections →
Developer advanced settings, and store it yourself as the dsh credential
`MEMOSTEM_MCP_TOKEN`. Never paste the token into a chat, a shell history, or
an issue. Details: [dsh guide](docs/mcp.md#deepseek-harness-dsh).

A custom MCP connection exposes server tools and instructions; it does not
install this repository's SKILL.md. Plugin loading and proactive suggestions
depend on the host.

See [the MCP connection guide](docs/mcp.md) for provider-specific setup and
server-side OpenAI API usage.

## Consent-first proactive capture

MCP clients receive guidance to make one brief save offer at a
natural stopping point when the current conversation produces independently
teachable general knowledge: a concept, general procedure, comparison,
mechanism, system structure, evidence-backed claim, knowledge question,
historical event, or language expression. The installable plugin also includes an implicitly discoverable
`memostem` skill with the same behavior.

The offer sends nothing and is not consent. The client may call a creation tool
only after a clear affirmative reply to that specific proposal or a direct
request identifying the current-conversation material. Before account
connection, that selection goes to the private guest shelf; after OAuth it
becomes an owner-scoped private pending draft. It must not repeat a
declined topic or propose sensitive, secret, credential, or do-not-retain
material. AI hosts decide whether and when to surface MCP instructions, so a
connection cannot guarantee an offer in every client.

Personal or company decisions, product policies, preferences, plans, tasks,
meeting outcomes, and autobiographical facts are outside this capture contract.
A direct request to save named eligible material already provides consent;
the assistant should verify the connection and create the requested drafts.
When MemoStem is explicitly invoked without named material and the current
conversation has no eligible candidate, the installed skill may apply the same
candidate, consent and draft flow to recent conversation context actually
provided by the host. If that context is unavailable, it reports the limitation
instead of fabricating a candidate. It never transfers the source transcript.

## Unified installer

The [`memostem`](https://www.npmjs.com/package/memostem) npm package (source in
[`cli/`](cli/README.md), Node 22 or later, no dependencies) installs MemoStem
into every supported host it finds on this machine:

```bash
npx memostem status                           # which hosts are installed
npx memostem install --dry-run                # print the plan; run and write nothing
npx memostem install                          # print the plan, confirm, apply
npx memostem install --host codex,grok --yes  # selected hosts, no prompt
```

To test unreleased changes, run `node cli/bin/memostem.mjs` from a checkout of
this repository instead.

Hosts: `claude`, `codex`, `antigravity`, `gemini`, `cursor` (aliases `grok`,
`grok-build`, `grok-bot`), `opencode`, `dsh`, or `all`. The installer runs the
same commands this page documents, merges `~/.cursor/mcp.json` without touching
other entries, and never asks for, reads, stores or prints a token: sign-in
happens inside each host.

## Install from this repository: Codex and Claude Code

### Codex

```bash
codex plugin marketplace add girapphe/memostem-plugins --ref main
codex plugin add memostem@memostem
codex plugin list
codex mcp login memostem --scopes knowledge:drafts:create,knowledge:context:read,knowledge:drafts:status
```

The scopes cover saving drafts, reading your approved knowledge, and checking
submitted draft batches. Existing grants are not widened automatically; log in
again with this command to reconsent.

Complete sign-in and consent in the OAuth page, then start a new Codex task so
the installed snapshot loads. In that task, ask:

> Check my MemoStem connection, then save the general knowledge I selected in this conversation as concise atomic memo and question-and-answer drafts.

The plugin calls `check_memostem_connection` first and verifies the draft
permission, then calls `create_knowledge_bundle_drafts`. A successful login or
tool listing alone does not prove that any draft was created. The assistant
must report the server's actual pending count and review link. Browser forms
are not a substitute for this plugin path.

### Claude Code

```bash
claude plugin marketplace add girapphe/memostem-plugins
claude plugin install memostem@memostem
claude plugin list
```

Run `/reload-plugins`, then `/mcp` to inspect the connection and complete OAuth
when prompted.

### Update or remove

```bash
# Codex
codex plugin marketplace upgrade memostem
codex plugin add memostem@memostem
codex plugin remove memostem@memostem

# Claude Code
claude plugin marketplace update memostem
claude plugin update memostem@memostem
claude plugin uninstall memostem@memostem
claude plugin marketplace remove memostem
```

## What the MCP exposes

Without an account, `save_guest_knowledge_bundles` keeps only specifically
selected current-conversation general knowledge in a private shelf of at most
ten cards for 90 days. Its opaque `workspace_token` is a private continuation
credential: clients reuse it as a tool argument and never display or log it.
The separate short-lived `review_url` opens a read-only view. At capacity,
`claim_guest_knowledge_workspace` starts OAuth and moves the same cards into
private pending review after consent. `validate_knowledge_bundle` and
`preview_knowledge_bundle` check one selected bundle without saving it.
`refresh_guest_knowledge_shelf_link` issues a new one-time shelf link when the
person asks to reopen the shelf; it adds no card and invalidates the previous
link. `start_memostem` displays localized onboarding or owner topic labels;
`connect_memostem` starts read-scope OAuth when required. Neither creates a card.

- `check_memostem_connection`: verify authentication and report granted scopes
  without reading or writing knowledge.
- `get_topic_context`: with `knowledge:context:read`, retrieve only the
  authenticated owner's knowledge. It defaults to active confirmed items;
  callers may explicitly request `active`, `pending`, `archived`, `superseded`,
  or recoverable `trashed` lifecycle states. It is not read-only: the server
  declares `readOnlyHint: false` because a request that selects active cards
  records which cards were reused (card content is not changed). That record
  can be saved when the request is made even if the call then returns an error
  instead of cards. Prefer `search_knowledge` and `get_knowledge_context` for
  plain lookups.
- `list_knowledge_catalog`: page through the owner's stable topic and tag IDs,
  canonical names, aliases, and active item counts without returning card bodies.
- `search_knowledge`: search active approved, non-superseded owner knowledge;
  exact matches rank before registered aliases and keyword matches.
- `get_knowledge_context`: retrieve canonical content, taxonomy, version, and
  selector-only provenance for exactly the selected item IDs across topics.
- `create_knowledge_bundle_drafts`: create structured private drafts across
  all 9 general-knowledge types (`concept`, `procedure`, `comparison`,
  `mechanism`, `structure`, `claim_evidence`, `question`, `event`,
  `expression`; never `decision`) from a specific suggestion the user
  confirmed, or material they directly asked to save from the current
  conversation. Each bundle must use `knowledge_scope: "general_knowledge"`.
- `review_knowledge_bundle_candidates`: present a bounded candidate selection
  before creation. The person chooses the cards and clicks **Add** or **Save**,
  as displayed. With direct save enabled, only the picker calls
  `confirm_knowledge_bundle_selection` with its signed selection.
  The picker confirms where each card went. In chat, use the confirmed result
  when available or direct the person to the picker’s save result.
- `create_card_drafts`: legacy compatibility fallback for flat concept drafts;
  prefer `review_knowledge_bundle_candidates` or
  `create_knowledge_bundle_drafts` for structured cards.
- `suggest_knowledge_context`: before drafting, find suitable owner topics,
  tags, and related active cards. It does not approve knowledge or create
  relationships.
- `get_card_neighborhood`: read a bounded page of one owner card's confirmed
  relationships and inferred shared-tag connections.
- `browse_memostem_cards`: browse or search the owner's active approved cards
  and open details; it changes nothing.
- `get_draft_batch_status`: with `knowledge:drafts:status`, read whether each
  submitted draft is still pending or was approved, merged, updated, or ignored
  by the owner. The tool cannot execute those actions.

Context packs use schema version 2 and label each item with its lifecycle and
verification status. Pending items remain unconfirmed candidates; non-pending
items are user-confirmed but not independently fact-checked. Explicit item
selection fails as one non-leaky request if any ID belongs to another owner,
is outside the requested lifecycle states, has expired from trash recovery, or
was permanently deleted. No context response contains raw conversation history.

An optional `resolution_proposal` contains a complete proposed final card,
target version, source item IDs, change summary, and reason. It is never a
partial patch or a completed merge. Draft creation cannot approve knowledge, publish to the public graph, or retain
a conversation transcript. Question-and-answer cards use answered `question`
bundles; they do not automatically enroll in practice. See the
[working payload example](plugins/memostem/skills/memostem/references/atomic-memo-flashcard.json)
and [the complete connection and capture guide](docs/mcp.md).

Picker and receipt actions (`confirm_knowledge_bundle_selection`,
`change_memostem_saved_card`) and the card-browser search
(`search_card_browser`) and its topic and tag view (`get_card_browser_map`)
are app-only: models never call them. So are the MemoStem Knowledge app's
reading tools and its card actions, which need the separate
`knowledge:items:write` permission and the person's click. Its private note tools need the separate
`knowledge:notes:manage` permission; models never read notes through them. See the [tool
access table](docs/mcp.md#tool-access-reference) for which tools are available
signed out, signed in, or app-only, and which write.

## Included skills

The plugin includes only `memostem`, which guides getting started and account
connection, explicit saves, consent-first suggestions, owner-scoped retrieval and
study, draft status, and save recovery through the available MemoStem tools.
Developer maintenance skills belong in the private application repository and
are excluded from every public plugin package.

## Contributing and releases

Maintainer steps (portal ZIP, local validation, versioning and release) are in
[docs/maintainers.md](docs/maintainers.md). `npm run check` is dependency-free.

## Contact

For support, partnership, or directory review questions, email
[support@girapphe.com](mailto:support@girapphe.com). Report security
issues as described in [SECURITY.md](SECURITY.md).

## Publication boundary

Only this repository is the public installation source. It contains manifests,
instructions, static skills, and connection metadata—not the MemoStem web or
mobile source, MCP implementation, authentication code, database schema,
migrations, credentials, environment files, user data, or provider secrets.
