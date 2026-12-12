---
name: new-addon
description: Create a new Cartograph add-on (a domain plugin such as RabbitMQ, Postgres, gRPC or event sourcing) end to end - design its kinds, edges and rules, scaffold the package the host loads by name, write real rules with tests, and wire it into a workspace. Use when the user wants a new add-on, plugin, domain or lens for Cartograph, or asks how to teach Cartograph a technology it does not know yet.
argument-hint: <id> [what the domain is, in a sentence]
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/new-addon.mjs" *)
---

# A new Cartograph add-on

An add-on is a domain's judgment as data: kinds a design can use, edges between them, and rules that
catch what a whiteboard cannot. The core never names a domain, and no add-on imports another. Read
`${CLAUDE_PLUGIN_ROOT}/skills/new-addon/references/contract.md` before you write any of it.

Arguments: `$ARGUMENTS` (the id first, then a description of the domain, if given).

## 1. Design before code

Ask for the domain in one sentence if it is missing, then design it with the `addon-architect`
agent (give it the id, the description, and the repo path). Its spec says:

- **Kinds**, each with the props a design actually decides and the real system's defaults.
  Five to eight kinds is typical. A thing with no decision attached is a prop, not a kind.
- **Edges**, named as verbs (`consumes`, `stored_in`), with their allowed ends.
- **Rules**: what fails in production, when, with which numbers, and the fix. Lead with the ones a
  senior engineer catches in review and a junior ships anyway. Each rule needs a sentence of why.
- **Bridges**: kinds of other add-ons its edges should reach (an event published on `kafka.topic`).
- **Lens roles**: which kinds are services, buffers, stores, messages, and the client defaults
  (timeouts, retries) the reliability lens should know.
- **A tool**, only if one question takes several generic calls plus domain knowledge to answer.

Show the user the spec in a short table and go on; it is cheap to change before the code exists.

## 2. Scaffold

Run the scaffold from the target repo (the Cartograph monorepo, the `cartograph-addons` repo, or any
folder for a standalone package). It detects which:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/new-addon.mjs" <id> --kinds a,b,c --edges "verb:a>b,verb2:b|c>a" [--bridges] [--lens] [--tool]
```

- `--kinds` and `--edges` come from the spec (kind names without the `<id>.` prefix).
- `--bridges` when the spec has bridges, `--lens` when it has lens roles, `--tool` when it earns one.
- Standalone: `--out <dir> --package <npm-name>`, and `--core <path>` to a local `packages/core`
  while `@cartograph/core` is not on npm.
- `--dry-run` first if you are unsure where it will write.

It writes `src/{kinds,rules,index}.ts` (plus `tools.ts`, `reliability.ts`), `test/rules.test.ts`,
`test/package.test.ts` (loads it through the host's real loader), a README and a judgment skill,
and in a monorepo adds the package to `scripts/build.mjs`. It never edits `cartograph.json`.

## 3. Make it real

Replace every `TODO` and both starter rules. Then:

1. Kinds and props from the spec, in `src/kinds.ts`. Required props get starter values in the palette.
2. One rule at a time in `src/rules.ts`, each with a test that fires and one that stays quiet. For
   more than three rules, hand them to the `rule-author` agent in a batch with the spec.
3. Bridges: extend `Bridges` and the options schema in `src/index.ts`; options are `.strict()`.
4. Lens adapter: roles, edge roles, the domain's real defaults with their `source`, and `refines` for
   lens checks the add-on's own rules make better.
5. Render: pale fills, a short label per kind; `reverse: true` on edges whose data flows `to` to `from`.
6. The judgment skill: numbered, opinionated steps a model follows when it designs in this domain,
   in the voice of the existing ones (`plugins/cartograph/skills/*/SKILL.md` in the Cartograph repo).

## 4. Prove it

In a monorepo: `npm install` (links the package), `npx vitest run packages/addon-<id>`,
`npm run typecheck`, `npm run build`. Standalone: `npm install && npm test && npm run typecheck && npm run build`.
Then have the `contract-guard` agent review the diff.

Do not enable the add-on in the Cartograph repo's own `cartograph.json` to try it: that is the demo
workspace and its smoke test expects every enabled add-on to ship a tool. Enable it in the project
whose design needs it:

```json
"addons": { "...": {}, "<id>": { } }
```

A package that is not `@cartograph/addon-<id>` adds `"package": "<npm-name>"` to its options. One
installed in that project's `node_modules` (not next to Cartograph) loads only when the person running
Cartograph sets `CARTOGRAPH_WORKSPACE_ADDONS=1`. Say so to the user; never set it for them in a repo file.

## 5. Report

What the add-on models, its rules by severity, what it bridges to, the test count, and every TODO
you could not settle (a default you guessed, a rule you left out) as a question.
