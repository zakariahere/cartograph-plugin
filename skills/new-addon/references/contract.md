# The Cartograph add-on contract, on one page

Source of truth: `packages/core/src/addon.ts` (the `AddOn` value) and `packages/core/src/plugins.ts`
(the `AddOnPackage` a host loads) in github.com/zakariahere/cartograph. Read those when this page and
the code disagree; the code wins, and this page is out of date.

## Two layers

```ts
// What the core reads. A plain value: the core never pattern-matches on a kind name.
export const acme: AddOn = { id, doc, elementTypes, edgeTypes, rules, tools?, render?, palette?, facet?, overlay?, importers?, exporters? };

// What a host imports by name (@cartograph/addon-<id>, or "package" in cartograph.json).
export const cartograph: AddOnPackage<Options> = {
  contract: 1,                 // a literal, never imported: it states what this code was built for
  id: "acme",                  // must equal the key cartograph.json enables it under
  options?: z.object({...}).strict(),   // absent = takes no options; a typo then fails naming the add-on
  create: (options, ctx) => acme,       // ctx.contributions(point) = what other packages contribute
  contributes?: { "reliability.adapter": acmeReliability },
};
```

The loader (`loadAddOns`) imports each package in cartograph.json order, checks the export is named
`cartograph`, the id, the contract against `ADDON_CONTRACT`, collects every package's `contributes`,
then calls `create` with the options parsed by the package's own schema. Order of keys in
cartograph.json is the order of layers and rules.

## Names

| Thing | Rule | Checked by |
| --- | --- | --- |
| add-on id | lowercase, e.g. `kafka`, `event-store` | convention, the scaffold |
| element and edge kinds | `<id>.<name>`, e.g. `kafka.consumer_group` | `Registry` throws |
| prop keys | never contain `:` (that marks a facet prop `<addon>:<key>`) | `Registry` throws |
| tools | `<id>_<verb>`, e.g. `cqrs_trace` | `Registry` throws |
| rule ids | `<id>.<what-is-wrong>`, e.g. `kafka.min-isr-vs-rf` | convention |
| element ids in models | `^[A-Za-z0-9][A-Za-z0-9._:-]*$`, at most 120 chars | core |
| edge ids | derived: `<from>><kind>><to>` | core, `model_link` |

## Kinds

```ts
{ kind: K.topic, doc: "...", props: z.object({ partitions: z.int().min(1), "replication.factor": z.int().min(1),
  "min.insync.replicas": z.int().min(1).default(1), ordering: z.enum(["none", "per-key"]).default("none") }),
  short: { "replication.factor": "rf" } }
```

- Props are what the design decides. Defaults are the real system's defaults (`acks` defaults to `all`
  because that is what the client does), so a rule reading `ctx.props(el)` sees what production does.
- A prop with no default and no `.optional()` is required: the palette must then give a starter value.
- Values are string, number or boolean only (JSONL snapshot). No arrays, no objects: model a list as
  elements and edges, or a comma-separated string when it is truly a label.
- `.describe()` a prop when its name does not say its unit or meaning; tools show descriptions.
- `short` keys feed the compact line format the tools print (`rf=3`). Keep them unambiguous.

## Edges

```ts
{ kind: K.consumes, doc: "Reads records from a topic.", from: [K.group, K.connector], to: [K.topic], props?: z.object({...}) }
```

Direction is the grammar of the sentence (`group consumes topic`), not the data flow. When data flows
`to` to `from`, say so in `render.edges[kind].reverse = true` and in the lens adapter's `reverse`.

## Bridges: meeting another add-on without importing it

An add-on never imports another. Where CQRS events travel on Kafka topics, the CQRS package takes the
other kinds as options and adds them to an edge's ends:

```ts
export const edgeTypes = (b: Bridges = {}): EdgeType[] => [
  { kind: K.publishedOn, doc: "...", from: [K.event], to: [...(b.channels ?? [])] },
];
options: z.object({ channels: Kinds.optional() }).strict(),
```

```json
"cqrs": { "channels": ["kafka.topic"], "stores": ["mongo.collection"] }
```

The wiring is data in the repo, reviewed in the same PR as the model. A bridge to a kind of an add-on
that is not enabled is simply not offered.

## Rules

```ts
{ id: "kafka.min-isr-vs-rf", doc: "...", check: (m, ctx) => Finding[] }
// Finding: { severity: "error" | "warn" | "info", rule, subjects: [shownOn, ...others], message, fix? }
```

- Pure functions of the model: no I/O, no clock, no randomness. Sort what you iterate so findings
  come out in a stable order (tests and diffs depend on it).
- Read props through `ctx.props(el)` (defaults applied); read another add-on's facet with
  `ctx.facet(target, "reliability")`.
- `error` = it breaks in production as designed. `warn` = it breaks under a likely condition. `info`
  = worth a look. The message says what breaks and when, with numbers from the model
  ("4 members for 3 partitions: 1 member idle"). The `fix` is a concrete edit (`min.insync.replicas=2`).
- Every rule gets a test that fires and one that stays quiet, built with schema-checked ops
  (see the scaffold's `build`, `put`, `link` helpers).

## Tools: only when a generic one is clearly worse

The generic tools (`model_outline`, `model_get`, `model_query`, `model_validate`, ...) cover reading.
An add-on tool earns its place when one question would otherwise take several calls plus domain
knowledge to combine them: `kafka_check_ordering`, `cqrs_trace`, `mongo_plan`, `agents_budget`,
and `adk_python` and `langchain_python`, which write the code skeleton a design stands for.

```ts
{ name: "acme_trace", description: "Acme only. <the question>. Use it instead of chaining model_get when <...>.",
  input: { thing: z.string().describe("..."), model: z.string().optional() }, readOnly: true,
  run: async (a, { workspace: ws }) => ({ text: trace(await ws.model(a.model as string | undefined), ws.registry.ruleCtx, a.thing as string) }) }
```

Answer in the compact line format (`<id> <kind> key=value`), lead with a verdict, return `OpError`
messages as `{ text, isError: true }`. Keep the pure function (`trace`) exported and tested on its own.

## Palette and render

- `palette`: what a person can drag in from the view, with starter props production would want (three
  replicas, not one). Each entry is checked against its own schema when the registry is built.
- `render.kinds[kind]`: `shape` (rectangle, ellipse, diamond), light `fill`, a `stroke`, a short `label`.
  Findings draw in red and amber, so keep fills pale. `render.edges[kind]`: `label`, `reverse`, `dashed`.

## The reliability lens

The lens (`@cartograph/addon-reliability`) grades flows against the Well-Architected reliability pillar
and names no domain. A domain add-on joins it by contributing an `Adapter`, importing the lens's types
only:

```ts
import type { Adapter } from "@cartograph/addon-reliability";
export const acmeReliability: Adapter = {
  addon: "acme",
  nodes: { [K.service]: "service", [K.queue]: "buffer", [K.db]: "store", [K.msg]: "message" },
  edges: { [K.calls]: { role: "call" }, [K.sends]: { role: "send" }, [K.reads]: { role: "receive", reverse: true } },
  facts: (t, m, ctx) => ({ /* timeout, retries, backoff, idempotent, delivery, failurePath, replicas, ... with `source` */ }),
  inbound?: (edge, role, m, ctx) => ({ /* what this domain's client does to calls INTO its nodes, e.g. a driver's defaults */ }),
  refines?: { "reliability.not-durable": { rules: ["acme.durability"], kinds: [K.db] } },
};
// in the package: contributes: { "reliability.adapter": acmeReliability }
```

- Roles: `service` runs code, `buffer` holds messages between services, `store` holds data at rest,
  `message` is a message type with no runtime, `infra` is ignored.
- Edge roles: `call`, `send`, `receive`, `dead-letter`, `handoff` (in-process, carries a flow, no check).
  An `EdgeMapper` function can pick the role per edge when the design decides it.
- Facts are what the real system does, defaults included, each with a `source` a reviewer can check
  ("delivery.timeout.ms default"). Absent means not there: a design that does not say it retries does not.
- `refines` hands a lens check to the add-on's own sharper rule, so nothing is checked twice.

## Packaging

- `package.json`: `"type": "module"`, `exports["."]` with `source` (src/index.ts, for tests and tsc),
  `types`, `default` (dist/index.js, what plain node loads). The core (and zod) are peers: host and
  add-ons share one copy, so an add-on's `OpError` is the host's.
- In the Cartograph monorepo, `scripts/build.mjs` lists the packages it bundles to `dist/`.
- A host loads add-ons installed next to it. One installed in a project's own `node_modules` loads only
  when the person running Cartograph sets `CARTOGRAPH_WORKSPACE_ADDONS=1`: a cloned repo must never
  decide what code runs. `"package"` in cartograph.json accepts npm names only, never a path or URL.
- Bump `ADDON_CONTRACT` in core when a change to `AddOn` can break an add-on built before it, and the
  literal in every add-on that is updated for it.
