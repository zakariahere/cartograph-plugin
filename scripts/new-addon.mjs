#!/usr/bin/env node
// Scaffolds a Cartograph add-on package that the host's loader can load by name.
//
//   node new-addon.mjs <id> [--kinds a,b] [--edges "uses:a>b,feeds:a|b>c"]
//                           [--bridges] [--lens] [--tool]
//                           [--root <dir>] [--out <dir>] [--package <npm-name>] [--core <path>]
//                           [--dry-run] [--force]
//
// Inside a Cartograph monorepo (a packages/core or packages/addon-* folder up the tree) it writes
// packages/addon-<id> as @cartograph/addon-<id>, adds it to scripts/build.mjs and, when the repo has
// a plugins/cartograph/skills folder, a judgment skill there. Anywhere else it writes a standalone
// package (--out, default ./cartograph-addon-<id>) with its own build, test and type check.
//
// It writes only new files, except the one-line build list edit, and never touches cartograph.json:
// enabling an add-on is a design decision the workspace's PR shows.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const HELP = `Usage: new-addon.mjs <id> [options]

  <id>                 add-on id: lowercase, e.g. "rabbitmq" or "event-store"
  --kinds a,b          element kinds, without the "<id>." prefix (default: service,store)
  --edges spec         edge kinds as name:from|from>to|to, comma separated
                       (default: uses:<first kind>><last kind>)
  --bridges            take options from cartograph.json: other add-ons' kinds the first edge may reach
  --lens               contribute an adapter to the reliability lens
  --tool               add one read-only MCP tool, <id>_summary
  --root dir           where to look for a Cartograph monorepo (default: cwd)
  --out dir            standalone only: target folder (default: ./cartograph-addon-<id>)
  --package name       standalone only: npm name (default: cartograph-addon-<id>)
  --core path          standalone only: a local @cartograph/core to depend on (file: link)
  --dry-run            print what would be written, write nothing
  --force              write into a folder that already exists
`;

// ---------- arguments ----------

const argv = process.argv.slice(2);
if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
  process.stdout.write(HELP);
  process.exit(argv.length === 0 ? 1 : 0);
}
const flags = new Set(["--bridges", "--lens", "--tool", "--dry-run", "--force"]);
const opts = {};
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (flags.has(a)) opts[a.slice(2)] = true;
  else if (a.startsWith("--")) {
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) die(`${a} needs a value`);
    opts[a.slice(2)] = v;
  } else positional.push(a);
}
const known = new Set(["kinds", "edges", "bridges", "lens", "tool", "root", "out", "package", "core", "dry-run", "force"]);
for (const k of Object.keys(opts)) if (!known.has(k)) die(`unknown option --${k}\n\n${HELP}`);
if (positional.length !== 1) die(`expected one add-on id, got ${positional.length}\n\n${HELP}`);

function die(msg) {
  process.stderr.write(`new-addon: ${msg}\n`);
  process.exit(1);
}

const id = positional[0];
// Lowercase so kinds, tool names and the package name agree; no "." (kind separator) or ":" (facet separator).
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) die(`"${id}" is not a valid add-on id: use lowercase letters, digits and single hyphens, starting with a letter`);
if (id.length > 30) die(`"${id}" is too long for an add-on id (30 characters at most)`);
const RESERVED = new Set(["core", "group", "external", "import", "claude", "cartograph"]);
if (RESERVED.has(id)) die(`"${id}" is reserved`);

const KIND = /^[a-z][a-z0-9_]*$/;
const kinds = (opts.kinds ?? "service,store").split(",").map((s) => s.trim()).filter(Boolean);
if (kinds.length === 0) die("--kinds needs at least one kind");
for (const k of kinds) if (!KIND.test(k)) die(`kind "${k}": use lowercase letters, digits and underscores, starting with a letter`);
if (new Set(kinds).size !== kinds.length) die("--kinds lists a kind twice");

const edges = (opts.edges ?? `uses:${kinds[0]}>${kinds[kinds.length - 1]}`)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((spec) => {
    const m = /^([a-z][a-z0-9_]*):([a-z0-9_|]+)>([a-z0-9_|]+)$/.exec(spec);
    if (!m) die(`edge "${spec}": expected name:from|from>to|to, e.g. uses:service>store`);
    const [, name, from, to] = m;
    const ends = (side) => side.split("|").filter(Boolean);
    for (const k of [...ends(from), ...ends(to)]) if (!kinds.includes(k)) die(`edge "${name}": "${k}" is not one of --kinds (${kinds.join(", ")})`);
    return { name, from: ends(from), to: ends(to) };
  });
if (new Set(edges.map((e) => e.name)).size !== edges.length) die("--edges lists an edge name twice");
for (const e of edges) if (kinds.includes(e.name)) die(`"${e.name}" is both a kind and an edge; give the edge a verb, e.g. "writes"`);

// ---------- where ----------

const camel = (s) => s.replace(/[-_]([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase());
const words = (s) => s.replace(/[-_]/g, " ");

/** A Cartograph monorepo: the core lives here, or add-on packages do (cartograph-addons). */
const findMonorepo = (start) => {
  let dir = resolve(start);
  for (;;) {
    const pkgs = join(dir, "packages");
    if (existsSync(join(dir, "package.json")) && existsSync(pkgs)) {
      const names = readdirSync(pkgs);
      if (names.includes("core") || names.some((n) => n.startsWith("addon-"))) return dir;
    }
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
};

const repo = opts.out || opts.package || opts.core ? undefined : findMonorepo(opts.root ?? process.cwd());
const mono = repo !== undefined;
const out = mono ? join(repo, "packages", `addon-${id}`) : resolve(opts.out ?? `cartograph-addon-${id}`);
const pkgName = mono ? `@cartograph/addon-${id}` : (opts.package ?? `cartograph-addon-${id}`);
if (!/^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(pkgName)) die(`"${pkgName}" is not an npm package name`);

if (existsSync(out) && readdirSync(out).length > 0 && !opts.force) die(`${out} already exists and is not empty (--force to write into it)`);

/** The contract the host's core speaks; an add-on states it as a literal. */
const contractOf = () => {
  const src = mono ? [join(repo, "packages", "core", "src", "plugins.ts")] : opts.core ? [join(resolve(opts.core), "src", "plugins.ts")] : [];
  for (const f of src) {
    if (!existsSync(f)) continue;
    const m = /export const ADDON_CONTRACT\s*=\s*(\d+)/.exec(readFileSync(f, "utf8"));
    if (m) return { contract: Number(m[1]), from: f };
  }
  return { contract: 1, from: undefined };
};
const { contract, from: contractFrom } = contractOf();
const hasLoader = contractFrom !== undefined;

/** The zod range the core uses, so host and add-on share one copy. */
const zodRange = () => {
  const f = mono ? join(repo, "packages", "core", "package.json") : opts.core ? join(resolve(opts.core), "package.json") : undefined;
  try {
    return JSON.parse(readFileSync(f, "utf8")).dependencies?.zod ?? "^4.0.0";
  } catch {
    return "^4.0.0";
  }
};

/**
 * How this package depends on the core and zod. The host and every add-on it loads must share one
 * copy of each, so both are peers. In a monorepo, copy what a sibling add-on already says: the repo's
 * convention wins over this script's.
 */
const SHARED = ["@cartograph/core", "zod"];
const deps = () => {
  const pick = (o = {}) => Object.fromEntries(Object.entries(o).filter(([k]) => SHARED.includes(k)));
  const lens = opts.lens ? { "@cartograph/addon-reliability": "*" } : {};
  if (mono) {
    const sibling = readdirSync(join(repo, "packages"))
      .filter((n) => n.startsWith("addon-") && n !== `addon-${id}`)
      .map((n) => join(repo, "packages", n, "package.json"))
      .find((f) => existsSync(f));
    if (sibling) {
      const p = JSON.parse(readFileSync(sibling, "utf8"));
      const section = (name, extra = {}) => {
        const v = { ...pick(p[name]), ...extra };
        return Object.keys(v).length ? { [name]: v } : {};
      };
      return { ...section("peerDependencies"), ...section("dependencies"), ...section("devDependencies", lens) };
    }
  }
  const core = opts.core ? `file:${relative(out, resolve(opts.core)).replaceAll("\\", "/")}` : "*";
  return {
    peerDependencies: { "@cartograph/core": "*", zod: zodRange() },
    devDependencies: { "@cartograph/core": core, zod: zodRange(), ...lens, ...(mono ? {} : { esbuild: "^0.28.0", typescript: "^5.9.0", vitest: "^5.1.0" }) },
  };
};

// ---------- files ----------

const K = Object.fromEntries([...kinds.map((k) => [k, camel(k)]), ...edges.map((e) => [e.name, camel(e.name)])]);
const firstEdge = edges[0];
const varName = camel(id);
const files = {};

files["package.json"] =
  JSON.stringify(
    {
      name: pkgName,
      ...(mono ? { private: true } : {}),
      version: "0.1.0",
      description: `Cartograph add-on: ${words(id)} design kinds, edges and rules.`,
      type: "module",
      main: "./dist/index.js",
      exports: { ".": { source: "./src/index.ts", types: "./src/index.ts", default: "./dist/index.js" } },
      files: ["dist", "src"],
      keywords: ["cartograph", "cartograph-addon"],
      ...(mono
        ? {}
        : {
            scripts: {
              build: "esbuild src/index.ts --bundle --packages=external --platform=node --target=node24 --format=esm --conditions=source --outfile=dist/index.js",
              test: "vitest run",
              typecheck: "tsc -p tsconfig.json",
            },
            engines: { node: ">=24" },
          }),
      ...deps(),
    },
    null,
    2,
  ) + "\n";

const kindEntries = [
  ...kinds.map((k) => `  ${K[k]}: "${id}.${k}",`),
  ...edges.map((e) => `  ${K[e.name]}: "${id}.${e.name}",`),
].join("\n");

const edgeTo = (e) => {
  const own = e.to.map((k) => `K.${K[k]}`).join(", ");
  return opts.bridges && e === firstEdge ? `[${own}, ...(bridges.targets ?? [])]` : `[${own}]`;
};
const edgeLines = edges
  .map(
    (e) =>
      `  {\n    kind: K.${K[e.name]},\n    doc: "TODO: one sentence on what ${words(e.name)} means in this domain.",\n` +
      `    from: [${e.from.map((k) => `K.${K[k]}`).join(", ")}],\n    to: ${edgeTo(e)},\n  },`,
  )
  .join("\n");

files["src/kinds.ts"] = `import type { EdgeType, ElementType } from "@cartograph/core";
import { z } from "zod";

/** Every kind starts with "${id}.": the registry refuses any other. */
export const K = {
${kindEntries}
} as const;
${
  opts.bridges
    ? `
/**
 * Where this add-on meets others, named in the workspace's cartograph.json and never imported:
 * \`targets\` are other add-ons' kinds that ${id}.${firstEdge.name} may reach, e.g. ["kafka.topic"].
 */
export interface Bridges {
  readonly targets?: readonly string[];
}
`
    : ""
}
/**
 * Props say what a design decides, with the defaults the real system has: a rule reads them through
 * ctx.props, which applies the defaults, so no rule re-implements one. Unknown keys are refused.
 */
export const elementTypes: ElementType[] = [
${kinds
  .map(
    (k) => `  {
    kind: K.${K[k]},
    doc: "TODO: one sentence on what a ${words(k)} is, and what its props mean.",
    props: z.object({
      owner: z.string().optional().describe("The team that answers for it."),
      critical: z.boolean().default(false).describe("Its loss stops something people pay for."),
    }),
  },`,
  )
  .join("\n")}
];

${opts.bridges ? "export const edgeTypes = (bridges: Bridges = {}): EdgeType[] => [" : "export const edgeTypes: EdgeType[] = ["}
${edgeLines}
];
`;

files["src/rules.ts"] = `import type { Element, Finding, Model, Rule } from "@cartograph/core";
import { K } from "./kinds.ts";

const OWN = new Set<string>(Object.values(K));

/** This add-on's elements, sorted by id so findings come out in a stable order. */
export const own = (m: Model): Element[] =>
  [...m.elements.values()].filter((e) => OWN.has(e.kind)).sort((a, b) => (a.id < b.id ? -1 : 1));

const touches = (m: Model, id: string): boolean => [...m.edges.values()].some((e) => e.from === id || e.to === id);

/**
 * Rules check what a whiteboard cannot. Each finding names its subjects (the first is where a view
 * shows it), says what breaks in production in the message, and gives a fix a reviewer can apply.
 * Replace these two starters with the domain's real rules, each with a test that fires and one that stays quiet.
 */
export const rules: Rule[] = [
  {
    id: "${id}.critical-owner",
    doc: "Something marked critical has an owner, so an incident has someone to page.",
    check: (m, ctx) =>
      own(m).flatMap((e): Finding[] => {
        const p = ctx.props(e);
        if (p.critical !== true || p.owner) return [];
        return [
          {
            severity: "warn",
            rule: "${id}.critical-owner",
            subjects: [e.id],
            message: \`\${e.id} is critical and has no owner: an incident on it pages nobody\`,
            fix: "owner=<team>",
          },
        ];
      }),
  },
  {
    id: "${id}.unconnected",
    doc: "An element with no edge at all is either not designed yet or not needed.",
    check: (m) =>
      own(m)
        .filter((e) => !touches(m, e.id))
        .map((e): Finding => ({
          severity: "info",
          rule: "${id}.unconnected",
          subjects: [e.id],
          message: \`\${e.id} is connected to nothing\`,
          fix: "link it to what it serves, or remove it",
        })),
  },
];
`;

if (opts.tool)
  files["src/tools.ts"] = `import type { ToolSpec } from "@cartograph/core";
import { OpError } from "@cartograph/core";
import { z } from "zod";
import { K } from "./kinds.ts";
import { own } from "./rules.ts";

/**
 * A tool earns its place only when the generic ones (model_outline, model_get, model_query,
 * model_validate) would take several calls plus domain knowledge to answer one question.
 * TODO: make this answer that question, or delete the file and the \`tools\` entry.
 */
export const tools: ToolSpec[] = [
  {
    name: "${id}_summary",
    description: "${pascal(id)} only. TODO: the one question this answers in one call, and when to use it instead of model_get.",
    input: { model: z.string().optional().describe("Model name; the only model when omitted.") },
    readOnly: true,
    run: async (a, { workspace: ws }) => {
      try {
        const m = await ws.model(a.model as string | undefined);
        const ctx = ws.registry.ruleCtx;
        const lines = own(m).map((e) => \`\${e.id} \${e.kind.slice(${id.length + 1})} critical=\${ctx.props(e).critical}\`);
        const links = [...m.edges.values()].filter((e) => e.kind === K.${K[firstEdge.name]}).length;
        return { text: [\`\${lines.length} ${words(id)} element(s), \${links} ${words(firstEdge.name)} edge(s)\`, ...lines].join("\\n") };
      } catch (e) {
        if (e instanceof OpError) return { text: e.message, isError: true };
        throw e;
      }
    },
  },
];
`;

if (opts.lens)
  files["src/reliability.ts"] = `import type { Adapter } from "@cartograph/addon-reliability";
import type { Element } from "@cartograph/core";
import { K } from "./kinds.ts";

/**
 * ${pascal(id)} seen by the reliability lens. The lens reasons only in roles and facts; this adapter
 * says which of this add-on's kinds is a service, a buffer or a store, how each edge carries a flow,
 * and what the real system does by default (its client's timeout, its retries), with the source of
 * each default so a reviewer can check it. Absent means "not declared", which the lens reads as "not there".
 * TODO: set the roles and the defaults this domain really has.
 */
export const ${varName}Reliability: Adapter = {
  addon: "${id}",
  nodes: {
${kinds.map((k, i) => `    [K.${K[k]}]: "${i === kinds.length - 1 && kinds.length > 1 ? "store" : "service"}",`).join("\n")}
  },
  edges: {
${edges.map((e) => `    [K.${K[e.name]}]: { role: "call" },`).join("\n")}
  },
  facts: (t, _m, ctx) => {
    if ("from" in t) return {};
    return { critical: ctx.props(t as Element).critical === true };
  },
};
`;

const renderLines = kinds
  .map((k, i) => `    [K.${K[k]}]: { shape: "${i === 0 ? "rectangle" : i % 2 ? "ellipse" : "diamond"}", fill: "#f5f7fb", stroke: "#4b6080", label: "${words(k)}" },`)
  .join("\n");

files["src/index.ts"] = `import type { AddOn, AddOnPackage, PaletteEntry, RenderHints } from "@cartograph/core";
${opts.bridges ? 'import { z } from "zod";\n' : ""}${opts.lens ? `import { ${varName}Reliability } from "./reliability.ts";\n` : ""}import { ${opts.bridges ? "type Bridges, " : ""}K, edgeTypes, elementTypes } from "./kinds.ts";
import { rules } from "./rules.ts";
${opts.tool ? 'import { tools } from "./tools.ts";\n' : ""}
export { ${opts.bridges ? "type Bridges, " : ""}K } from "./kinds.ts";
${opts.lens ? `export { ${varName}Reliability } from "./reliability.ts";\n` : ""}
/** How a view and an Excalidraw export draw each kind. Keep fills light: findings draw in red and amber. */
const render: RenderHints = {
  kinds: {
${renderLines}
  },
  edges: {
${edges.map((e) => `    [K.${K[e.name]}]: { label: "${words(e.name)}" },`).join("\n")}
  },
};

/** What a person can drag in from the view, with the starter props production would want. */
const palette: PaletteEntry[] = [
${kinds.map((k) => `  { kind: K.${K[k]}, props: { critical: false } },`).join("\n")}
];

${
  opts.bridges
    ? `/** The add-on, built with the bridges the workspace's cartograph.json passes. */
export const ${varName} = (bridges: Bridges = {}): AddOn => ({`
    : `export const ${varName}: AddOn = {`
}
  id: "${id}",
  doc: "TODO: one sentence a model reads to decide whether this add-on is the one to use.",
  elementTypes,
  edgeTypes${opts.bridges ? ": edgeTypes(bridges)" : ""},
  rules,
${opts.tool ? "  tools,\n" : ""}  render,
  palette,
  importers: [],
  exporters: [],
}${opts.bridges ? ")" : ""};
${
  opts.bridges
    ? `
/** A full kind of another add-on, e.g. kafka.topic. */
const Kinds = z.array(z.string().regex(/^[a-z][a-z0-9-]*\\.[a-z][a-z0-9_-]*$/, "a full kind, e.g. kafka.topic"));
`
    : ""
}
/**
 * The package as a host loads it, by name, from cartograph.json. The contract is a literal on
 * purpose: it says which add-on contract this code was built for, so a host that speaks another
 * refuses it with a clear message instead of failing inside a rule.
 */
export const cartograph: AddOnPackage${opts.bridges ? "<Bridges>" : ""} = {
  contract: ${contract},
  id: "${id}",
${opts.bridges ? "  options: z.object({ targets: Kinds.optional() }).strict(),\n  create: (bridges) => " + varName + "(bridges),\n" : `  create: () => ${varName},\n`}${opts.lens ? `  contributes: { "reliability.adapter": ${varName}Reliability },\n` : ""}};
`;

const addonExpr = opts.bridges ? `${varName}()` : varName;
const firstFrom = firstEdge.from[0];
const firstTo = firstEdge.to[0];
/** A kind the first edge may not start from, to show the schema refusing it; none when it starts from every kind. */
const wrongFrom = kinds.find((k) => !firstEdge.from.includes(k));

files["test/rules.test.ts"] = `import { type Model, type Op, type Props, Registry, applyOp, emptyModel } from "@cartograph/core";
import { describe, expect, it } from "vitest";
import { ${varName} } from "../src/index.ts";

const reg = new Registry([${addonExpr}]);

/** Every op is schema-checked like a real write, so a test cannot build a model the tools would refuse. */
const build = (...ops: Op[]): Model =>
  ops.reduce((m, op) => {
    const errs = reg.validateOp(m, op);
    if (errs.length) throw new Error(errs.join("; "));
    return applyOp(m, op);
  }, emptyModel("t"));

const put = (id: string, kind: string, props: Props = {}): Op => ({ op: "put", id, kind: \`${id}.\${kind}\`, name: id, props });
const link = (from: string, kind: string, to: string): Op => ({ op: "link", id: \`\${from}>${id}.\${kind}>\${to}\`, kind: \`${id}.\${kind}\`, from, to });
const fired = (m: Model, rule: string) => reg.validate(m).filter((f) => f.rule === rule);

describe("${id}.critical-owner", () => {
  it("fires on a critical ${words(firstFrom)} with no owner", () => {
    expect(fired(build(put("a", "${firstFrom}", { critical: true })), "${id}.critical-owner")).toMatchObject([{ severity: "warn", subjects: ["a"] }]);
  });
  it("stays quiet with an owner, and when critical is left at its default", () => {
    expect(fired(build(put("a", "${firstFrom}", { critical: true, owner: "team-a" }), put("b", "${firstFrom}")), "${id}.critical-owner")).toEqual([]);
  });
});

describe("${id}.unconnected", () => {
  it("fires on an element with no edge", () => {
    expect(fired(build(put("a", "${firstFrom}")), "${id}.unconnected")).toMatchObject([{ severity: "info", subjects: ["a"] }]);
  });
  it("stays quiet once it is linked", () => {
    const m = build(put("a", "${firstFrom}"), put("b", "${firstTo}"), link("a", "${firstEdge.name}", "b"));
    expect(fired(m, "${id}.unconnected")).toEqual([]);
  });
});

describe("schema", () => {
  it("refuses a prop the kind does not declare", () => {
    expect(() => build(put("a", "${firstFrom}", { colour: "red" }))).toThrow();
  });
${
  wrongFrom
    ? `  it("refuses an edge between kinds it does not connect", () => {
    expect(() => build(put("a", "${wrongFrom}"), put("b", "${firstTo}"), link("a", "${firstEdge.name}", "b"))).toThrow();
  });
`
    : ""
}});
`;

if (hasLoader || !mono)
  files["test/package.test.ts"] = `import { ADDON_CONTRACT, Registry, loadAddOns } from "@cartograph/core";
import { describe, expect, it } from "vitest";
import { cartograph } from "../src/index.ts";

/** Loads the package the way the host does, through its own loader, so a contract drift fails here first. */
const load = (options: Record<string, unknown> = {}) =>
  loadAddOns(
    ".",
    { models: "docs/architecture", opLog: ".cartograph", addons: ["${id}"], addonOptions: { "${id}": options } },
    { packageOf: () => "${pkgName}", importer: async () => import("../src/index.ts") },
  );

describe("package", () => {
  it("is built for the contract this core speaks", () => {
    expect(cartograph.contract).toBe(ADDON_CONTRACT);
  });
  it("loads through the host's loader under its id", async () => {
    const [addon] = await load();
    expect(addon?.id).toBe("${id}");
  });
  it("builds a registry: kinds and tools namespaced, palette accepted by its own schemas", async () => {
    const addons = await load();
    expect(() => new Registry(addons)).not.toThrow();
  });
  it("refuses options it does not know, naming the add-on", async () => {
    await expect(load({ nope: true })).rejects.toThrow(/${id}/);
  });
});
`;

files["README.md"] = `# ${pkgName}

A [Cartograph](https://github.com/zakariahere/cartograph) add-on for ${words(id)} designs.

TODO: two sentences on what it models and the decisions its rules check.

## Enable it

In the workspace's \`cartograph.json\`:

\`\`\`json
${JSON.stringify({ addons: { [id]: { ...(opts.bridges ? { targets: ["kafka.topic"] } : {}), ...(mono ? {} : { package: pkgName }) } } }, null, 2)}
\`\`\`
${mono ? "" : "\nInstalled in a project rather than next to Cartograph, it loads only where the person running Cartograph sets `CARTOGRAPH_WORKSPACE_ADDONS=1`.\n"}

## Kinds

| Kind | What it is |
| --- | --- |
${kinds.map((k) => `| \`${id}.${k}\` | TODO |`).join("\n")}
${edges.map((e) => `| \`${id}.${e.name}\` (edge) | ${e.from.join(", ")} to ${e.to.join(", ")}${opts.bridges && e === firstEdge ? ", plus the \`targets\` bridges" : ""} |`).join("\n")}

## Rules

| Rule | Severity | What it catches |
| --- | --- | --- |
| \`${id}.critical-owner\` | warn | A critical element nobody owns. |
| \`${id}.unconnected\` | info | An element linked to nothing. |
`;

const skillDir = mono && existsSync(join(repo, "plugins", "cartograph", "skills")) ? join(repo, "plugins", "cartograph", "skills", id) : join(out, "skill");
const skill = `---
name: ${id}-design
description: Design and review ${words(id)} systems with Cartograph. Use when adding or reviewing ${kinds.map(words).join(", ")} in a Cartograph model. TODO: name the questions this answers.
---

# ${pascal(id)} design with Cartograph

The tools give ability; this skill gives judgment. TODO: one line on the stance, the way a senior
${words(id)} engineer would put it.

1. Read with \`model_outline\` first, then \`model_get\` on what you change. Never ask for the whole model.
2. TODO: the defaults a new ${words(kinds[0])} gets, and why.
3. Every critical element names its \`owner\`.
4. Run \`model_validate\` after every write and fix errors before proposing the change.
`;

// ---------- write ----------

const written = [];
const write = (path, text) => {
  written.push(relative(process.cwd(), path) || path);
  if (opts["dry-run"]) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

for (const [rel, text] of Object.entries(files)) write(join(out, rel), text);
if (!existsSync(join(skillDir, "SKILL.md"))) write(join(skillDir, "SKILL.md"), skill);

if (!mono) {
  write(
    join(out, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          noUncheckedIndexedAccess: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          skipLibCheck: true,
          isolatedModules: true,
          verbatimModuleSyntax: true,
          types: ["node"],
          customConditions: ["source"],
        },
        include: ["src", "test"],
      },
      null,
      2,
    ) + "\n",
  );
  write(
    join(out, "vitest.config.ts"),
    `import { defineConfig } from "vitest/config";\n\n// Run the TypeScript sources of this package and of @cartograph/core, never a stale build.\nexport default defineConfig({ ssr: { resolve: { conditions: ["source", "import", "default"] } } });\n`,
  );
  write(join(out, ".gitignore"), "node_modules/\ndist/\n");
}

// The monorepo's build list is the one file outside the new folder: without it the package has no dist/ and plain node cannot load it.
let buildNote = "";
if (mono) {
  const buildFile = join(repo, "scripts", "build.mjs");
  const src = existsSync(buildFile) ? readFileSync(buildFile, "utf8") : "";
  const m = /const PACKAGES = \[([^\]]*)\];/.exec(src);
  if (m && m[1].includes(`"addon-${id}"`)) buildNote = "scripts/build.mjs already builds it";
  else if (m) {
    write(buildFile, src.replace(m[0], `const PACKAGES = [${m[1].trimEnd()}, "addon-${id}"];`));
    buildNote = `added "addon-${id}" to PACKAGES in scripts/build.mjs`;
  } else buildNote = `add "addon-${id}" to the packages your build bundles to packages/addon-${id}/dist/index.js`;
}

// ---------- report ----------

const enable = opts.bridges ? `"${id}": { "targets": ["<other add-on's kind>"] }` : `"${id}": {}`;
const pkgOpt = mono ? "" : `, with "package": "${pkgName}" in its options`;
const lines = [
  `${opts["dry-run"] ? "would write" : "wrote"} ${pkgName} (${mono ? `monorepo at ${repo}` : "standalone"}), add-on contract ${contract}${contractFrom ? "" : " (assumed: no core with a loader found)"}`,
  ...written.map((f) => `  ${f}`),
  "",
  "next:",
  ...(mono
    ? [
        "  npm install                       # links the new workspace package",
        `  npx vitest run packages/addon-${id}`,
        "  npm run typecheck",
        `  ${buildNote}`,
      ]
    : ["  npm install && npm test && npm run typecheck", "  npm run build                     # dist/index.js is what the host imports"]),
  `  replace every TODO; then enable it in a workspace's cartograph.json: ${enable}${pkgOpt}`,
  ...(!mono ? ["  a package installed in a project (npm i -D) loads only where CARTOGRAPH_WORKSPACE_ADDONS=1 is set"] : []),
  ...(mono && !hasLoader ? ["  note: this core has no add-on loader (packages/core/src/plugins.ts); test/package.test.ts was not written"] : []),
];
process.stdout.write(lines.join("\n") + "\n");
