# cartograph-plugin

A Claude Code plugin for working on [Cartograph](https://github.com/zakariahere/cartograph) and with
it: change a design model, the core or an add-on, and scaffold a brand-new add-on that Cartograph's
host loads by name.

Cartograph keeps software designs as typed models in Git, checked by add-on rules and edited by
Claude through MCP tools. Its own plugin (in the Cartograph repo) gives Claude the MCP server and one
judgment skill per add-on. This plugin is the workbench next to it: how to change the designs and the
tool itself without breaking what makes it reviewable.

## Install

```powershell
claude plugin marketplace add zakariahere/cartograph-plugin; claude plugin install cartograph-dev@cartograph-plugin
```

Restart Claude Code. Skills show up as `/cartograph-dev:<skill>`, agents as `cartograph-dev:<agent>`.
The scaffold needs Node 24, the version Cartograph runs on.

### The add-on skills

This marketplace also lists `cartograph-addons`, the plugin with one design skill per add-on, from
[its own repo](https://github.com/zakariahere/cartograph-addons):

```powershell
claude plugin install cartograph-addons@cartograph-plugin
```

| Skill | Designs |
| --- | --- |
| `langchain-design` | Agents on LangChain, LangGraph, Deep Agents and LangSmith |
| `adk-design` | Agents on Google's Agent Development Kit |
| `agent-design` | Agent systems with no framework picked yet |
| `kafka-design`, `mongo-design`, `cqrs-design` | Topics and consumers, documents and indexes, commands and events |

## What is in it

### Skills

| Skill | Use it to |
| --- | --- |
| `edit-design` | Create or change a design model (`docs/architecture/*.cg.jsonl`): read narrow, write in transactions, validate, leave rationale as comments. Picks the add-on that fits: LangChain, LangGraph and Deep Agents designs go in `langchain`, Google ADK ones in `adk`. Falls back to canonical hand edits when no Cartograph server runs. |
| `change-addon` | Change an existing add-on: a kind, a prop or its default, an edge, a rule, a tool, a bridge, the lens adapter, with the models, tests and docs that depend on it. |
| `change-core` | Change the domain-free core, the MCP tools, the live view or the server while keeping Cartograph's invariants: no domain in the host, canonical JSONL, every change an op, a versioned add-on contract. |
| `new-addon` | Design, scaffold, implement and prove a new add-on, e.g. `/cartograph-dev:new-addon rabbitmq "RabbitMQ exchanges, queues and bindings"`. |

### Agents

| Agent | Does |
| --- | --- |
| `addon-architect` | Turns a domain description into an add-on spec: kinds and props with the real system's defaults (checked against current docs), edges, rules with severities and fixes, bridges, lens roles, and the scaffold command. Writes nothing. |
| `rule-author` | Writes an add-on's rules test first: one test that fires and one that stays quiet per rule, then the check. |
| `design-reviewer` | Reviews a model like a design PR, through the MCP tools: validation, the reliability lens, the domain tools (`langchain_python` and `adk_python` included), then what rules cannot see. Read-only. |
| `contract-guard` | Reviews a diff to Cartograph or an add-on against the project's invariants before a PR. Read-only. |

### The scaffold

`scripts/new-addon.mjs` writes an add-on package that follows the loader contract
(`AddOnPackage`, `contract: 1`, loaded by name from `cartograph.json`):

```powershell
node scripts/new-addon.mjs rabbitmq --kinds publisher,exchange,queue,consumer --edges "publishes:publisher>exchange,binds:exchange>queue,consumes:consumer>queue" --lens
```

- In a Cartograph monorepo (the Cartograph repo or `cartograph-addons`) it writes
  `packages/addon-<id>` as `@cartograph/addon-<id>`, copies a sibling add-on's dependency convention,
  adds the package to `scripts/build.mjs`, and a judgment skill under `plugins/cartograph/skills/`.
- Anywhere else it writes a standalone package with its own build, tests and type check
  (`--out`, `--package`, and `--core <path>` while `@cartograph/core` is not on npm).
- `--bridges` takes other add-ons' kinds as options, `--lens` contributes a reliability-lens adapter,
  `--tool` adds one read-only MCP tool. `--dry-run` shows what it would write.
- Every package comes with rule tests and a package test that loads it through the host's real
  loader, so a contract drift fails in its own test suite first. It never edits `cartograph.json`.

## Development

```powershell
npm test; claude plugin validate . --strict
```

`npm test` scaffolds add-ons in every mode into a temporary folder and checks what they contain. CI
also scaffolds one into a checkout of Cartograph's `main` and runs its tests and type check there.

## License

Apache-2.0, like Cartograph.
