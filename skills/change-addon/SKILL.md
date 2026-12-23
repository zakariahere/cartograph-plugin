---
name: change-addon
description: Change an existing Cartograph add-on (Kafka, MongoDB, CQRS, agents, Google ADK, LangChain, the reliability lens, or a third-party one) - add or change a kind, a prop or its default, an edge, a rule, a tool, the palette, render hints, a bridge option, or its reliability-lens adapter, with tests and docs that keep up. Use when the user asks to teach an add-on something, fix a false positive or a missed finding, or change what an add-on allows.
argument-hint: <add-on id> <what to change>
---

# Changing a Cartograph add-on

Read `${CLAUDE_PLUGIN_ROOT}/skills/new-addon/references/contract.md` for the shapes. An add-on lives in
`packages/addon-<id>/` (Cartograph or `cartograph-addons` repo): `src/kinds.ts` (kinds, props, edges),
`src/rules.ts`, `src/tools.ts`, `src/reliability.ts` (lens adapter), `src/index.ts` (render, palette,
the `cartograph` package export), tests in `test/`, its judgment skill, and a doc in `docs/`.

## Before you edit

1. Read the add-on's `kinds.ts` and `rules.ts`, its doc in `docs/`, and its skill. A rule's `doc`
   and the doc page usually say why it is the way it is.
2. Find who depends on what you change, across the repo, not only in the add-on:
   - kind and prop names: models (`docs/architecture/*.cg.jsonl`), other add-ons' bridge options in
     `cartograph.json`, the add-on's lens adapter, its palette, tests, the skill, the README tables;
   - a default: every rule that reads it through `ctx.props`, and the lens adapter's facts.
3. Never edit a `.cg.jsonl` that has uncommitted changes you did not make (`git status`). Someone is
   designing in it.

## Kinds of change

- **New prop**: optional or with the real system's default, so existing models stay valid. A new
  required prop breaks every model that has the kind: say so, and give it a default instead unless
  the user insists. Add a palette starter value if it is required.
- **Renamed kind or prop**: it breaks committed models. Migrate every model in the repo in the same
  change (through the MCP tools when a server runs on that workspace, by careful hand edits otherwise,
  keeping the canonical JSONL form), and say in the PR that other workspaces must migrate too.
- **Changed default**: it changes what every rule sees on every model that left the prop unset. Run
  the add-on's tests and `model_validate` on the repo's models before and after, and report the
  findings that appeared or went away.
- **New or changed rule**: a test that fires and one that stays quiet, with numbers from the model in
  the message and a concrete `fix`. For a false positive, first write the failing test that reproduces
  it from the user's case, then fix the rule.
- **New edge or bridge**: bridges are options, never imports. Add the kind list to the options
  schema (`.strict()`), and show the `cartograph.json` line in the docs.
- **New tool**: only when a generic tool is clearly worse (see the contract page). Named `<id>_...`,
  `readOnly: true` unless it writes, a pure exported function tested on its own.
- **Lens adapter**: facts are what the real system does, each with a `source`. When the add-on's own
  rule now checks something better than a lens check, add it to `refines`.
- **Anything that changes the `AddOn` shape** is a core change: use the `change-core` skill.

## Keep the rest in step

- Tests: `npx vitest run packages/addon-<id>`, then the whole suite (`npm test`): the server tests
  load the example models with every add-on.
- `npm run typecheck`. After a change to what ships, `npm run build && npm run smoke`.
- The README tables (rule counts, tools), the add-on's doc page, and its judgment skill when the
  change alters what a designer should do.
- Ask the `contract-guard` agent to review the diff before you open a PR.
