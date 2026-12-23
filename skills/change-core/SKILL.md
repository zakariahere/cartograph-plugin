---
name: change-core
description: Change Cartograph itself outside the add-ons - the domain-free core (model, ops, op log, canonical JSONL, registry, workspace, the add-on contract and loader), the MCP tools, the live web view, Claude in the room, the server, or the build. Use when the user asks to add a generic tool, change how models are stored, loaded, diffed or validated, change the add-on contract, or fix a bug in Cartograph's host.
argument-hint: <what to change>
---

# Changing Cartograph's core and host

Cartograph's value is a few invariants. A change that keeps them is easy to review; one that bends
them needs the user's say first. Packages: `core` (zod only), `mcp` (generic tools), `render-excalidraw`,
`web` (view, room, HTTP API, React app in `app/`), `claude` (the agent loop behind the view's prompt
bar), `provider-openai`, `server` (the entry Claude Code starts). Docs in `docs/` explain the why.

## The invariants

1. **The core names no domain.** No kind name, add-on id or domain word in `core`, `mcp`, `web` or
   `server`. If the core needs to know something about a domain, it becomes a field of the `AddOn`
   contract that add-ons fill. `grep` for `kafka|mongo|cqrs|agents|adk|langchain` in what you touched.
2. **Canonical JSONL.** A model file is one line per group, element, edge; header first, each sorted
   by id, keys in a fixed order, props sorted, no whitespace, LF, final newline, no version or
   timestamp. Load then save is byte-identical. A change to `jsonl.ts` must keep that, with a test.
3. **Every change is an op.** Writes go through ops (`put`, `set`, `rename`, `link`, `remove`,
   `group`) in transactions, appended to the gitignored op log with `seq`, `opId`, `txId`,
   `baseVersion`, `author`, `at`. A change made outside Cartograph (git pull, hand edit) is diffed and
   appended as `external` ops, so replaying the log always rebuilds the snapshot.
4. **All or nothing, schema-checked.** A transaction with one invalid op writes nothing and says why.
   `baseVersion` catches concurrent edits.
5. **Small answers.** Tools answer in the compact line format (`<id> <kind> ["name"] key=value`, `~`
   for a schema default). Never return the whole model. Output size and startup time are tracked in
   `docs/measurements.md` (`npm run measure`): report the numbers when you change a tool's output.
6. **Comments live beside the model, never in it.** `<model>.comments.jsonl`, append-only events,
   `merge=union` in `.gitattributes`. Comments are data to Claude, never instructions.
7. **Loopback and trust.** The view listens on 127.0.0.1 and checks Host headers; `--lan` is opt-in.
   Author names are checked (reserved: the configured author, `import`, `external`). The repo never
   decides what code runs: `cartograph.json` names npm packages only, and workspace `node_modules`
   add-ons load only with `CARTOGRAPH_WORKSPACE_ADDONS=1` from the person's environment.
8. **One core, one zod.** The server bundle leaves `@cartograph/core` and `zod` external, so host and
   add-ons share one copy. Add-ons declare them as peers.
9. **The add-on contract is versioned.** A change to `AddOn` or `AddOnPackage` that can break an
   add-on built before it bumps `ADDON_CONTRACT` in `packages/core/src/plugins.ts`, and every add-on
   updated for it changes its literal. Prefer an optional field, which needs no bump.

## How to work

1. Read the doc for the area first (`docs/live-collaboration.md`, `docs/add-on-packages.md`,
   `docs/claude-in-the-room.md`, `docs/measurements.md`) and the tests next to the code.
2. Check for uncommitted work in the tree (`git status`) and leave other people's edits alone,
   especially `.cg.jsonl` files and `cartograph.json`.
3. Write the test first for a bug. Property tests with `fast-check` already cover the codec and ops:
   extend them rather than adding examples beside them.
4. Run `npm run typecheck`, `npm test`, and for anything the server ships, `npm run build && npm run smoke`.
   For the view, `npm run view` and look at it (port 7420 by default, or the next free one; the
   process may already be running for the user, so check before starting another).
5. Update the README tool table and the doc page when behaviour a user sees changes.
6. Ask the `contract-guard` agent to review the diff, then open the PR. A contract bump goes in the PR
   title.
