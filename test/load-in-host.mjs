// Run from the root of a Cartograph checkout after `npm run build`: loads an add-on the way the
// shipped host does (plain node, the built core, the package found by name), builds the registry, and
// validates a one-element model with every add-on loaded beside it.
//   node <plugin>/test/load-in-host.mjs <id> [options as JSON]
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [id, raw = "{}"] = process.argv.slice(2);
const require = createRequire(join(process.cwd(), "package.json"));
const core = await import(pathToFileURL(require.resolve("@cartograph/core")).href);
const config = { models: "docs/architecture", opLog: ".cartograph", addons: ["kafka", id, "reliability"], addonOptions: { [id]: JSON.parse(raw) } };
const addons = await core.loadAddOns(process.cwd(), config, { packageOf: (a) => `@cartograph/addon-${a}` });
const reg = new core.Registry(addons);
const kind = addons.find((a) => a.id === id).elementTypes[0].kind;
const op = { op: "put", id: "probe", kind, name: "probe", props: { critical: true } };
const errs = reg.validateOp(core.emptyModel("probe"), op);
if (errs.length) throw new Error(errs.join("; "));
const findings = reg.validate(core.applyOp(core.emptyModel("probe"), op));
console.log(`loaded ${addons.map((a) => a.id).join(", ")}; ${kind} gives ${findings.map((f) => f.rule).join(", ")}`);
if (!findings.some((f) => f.rule === `${id}.critical-owner`)) process.exit(1);
