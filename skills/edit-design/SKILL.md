---
name: edit-design
description: Create or change a Cartograph design model (a .cg.jsonl file under docs/architecture) - add, rename, move, connect or remove elements, edges and groups, set props, fix findings, start a new model - through Cartograph's MCP tools, or by careful hand edits when no server runs. Use when the user asks to design, sketch, model, change or fix an architecture in a repo that has a cartograph.json, whatever the domain.
argument-hint: [model] <what to change>
---

# Changing a Cartograph design

A design is a model, not a picture. Every change is a recorded op, checked against the add-ons'
schemas, and reviewed as a one-line diff in a PR. Your job is to change the design the way a senior
architect would, and to leave the model valid.

## Where you are

1. Find `cartograph.json` (workspace root). It names the models folder (usually `docs/architecture`)
   and the enabled add-ons with their bridge options. Only those add-ons' kinds exist here.
2. Check for the Cartograph MCP tools (`model_outline`, `model_upsert`, ...; usually server
   `cartograph`). With them, use them: they record ops under your author, check schemas, return
   findings, and drive the live view people may be watching. Without them, see "No server" below.
3. `git status` the model files. Uncommitted changes you did not make are someone's work in
   progress: never rewrite or reformat such a file; change it only through the tools, which append ops.
4. If the user has the view open, `comment_list` first: open threads often hold a decision already
   taken. Load this plugin's sibling skills when a domain is involved (the per-add-on skills such as
   `kafka-design`, `cqrs-design`, `mongo-design`, `agent-design`, `adk-design`, `langchain-design`,
   `reliability-review`, `design-room` ship with Cartograph's own plugin and the `cartograph-addons`
   plugin). Agents built on Google's ADK go in the `adk` add-on, and those on LangChain, LangGraph or
   Deep Agents in `langchain`, each in the framework's own class names; other agents in `agents`.

## Change it

1. **Read narrow.** `model_outline` (optionally scoped to a group), then `model_get(id, depth)` on
   what you will touch, `model_query` for "who consumes X". Never ask for the whole model.
2. **Write in one transaction per intent.** `model_upsert(items)` for elements and groups (`kind:
   "group"`), `model_link(items)` for edges (id is derived `from>kind>to`), `model_remove(ids)`
   (cascades to edges). Pass `baseVersion` from your read when people are editing too. Short kinds
   and short prop keys are accepted.
3. **Ids** are stable, lowercase, dotted or dashed (`orders-api`, `billing.dlq`): they appear in
   diffs and comments. Rename with `name`, not by changing the id.
4. **Groups** are bounded contexts or teams, not layers. An element belongs to one group.
5. **Validate after every write.** The write answer carries the findings on what changed; run
   `model_validate` for the whole picture. Fix errors before you propose the design; explain any
   warning you leave and why.
6. **Leave rationale.** For a non-obvious choice, `comment_add(on=<id>)` with what you chose, what you
   rejected and why, in one or two sentences. Point at what you explain with `model_highlight`.
7. **Report** with `model_diff(sinceVersion)`: the ops by transaction, the findings before and after.

## A new model

`model_upsert` with `model: "<name>"` creates `docs/architecture/<name>.cg.jsonl` on first write
(lowercase, dashed). Start from the entry points and the data flow, group by bounded context, then
let the rules tell you what is missing. Five well-propped elements beat thirty bare boxes.

## No server

Install hint for the user, as a one-liner from the project root (Cartograph built locally):
`claude mcp add cartograph -- node --max-old-space-size=96 "<path to cartograph>\dist\cartograph.mjs"`.

If they want the change now without it, edit the `.cg.jsonl` by hand, keeping it canonical, so the
diff stays one line per change and Cartograph imports it as `external` ops next time it opens:

- First line `{"cartograph":1,"model":"<name>"}`; then groups, then elements, then edges, each block
  sorted by id (code-unit order).
- Keys in this order: group `{"t":"group","id","name","parent"?}`, element
  `{"t":"el","id","kind","name","group"?,"props"?}`, edge `{"t":"edge","id","kind","from","to","props"?}`.
  Props sorted by key, omitted when empty, values string, number or boolean only.
- Edge id is exactly `<from>><kind>><to>`. Full kinds only (`kafka.topic`), and props only from the
  kind's schema (read it in the add-on's `src/kinds.ts`).
- No spaces, LF endings, a final newline.

Hand edits skip the schema check, so say plainly that the model is unvalidated until the server
loads it, and list what you could not check.
