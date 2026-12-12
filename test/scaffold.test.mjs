// Scaffolds add-ons in each mode into a temporary folder and checks what comes out: the files, the
// package shape the loader needs, the contract literal, and that every generated .ts file parses.
// The generated tests themselves run in CI, inside a checkout of Cartograph (see .github/workflows).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/new-addon.mjs", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "cg-scaffold-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
const ok = (cwd, ...args) => {
  const r = run(cwd, ...args);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const read = (...p) => readFileSync(join(...p), "utf8");
const json = (...p) => JSON.parse(read(...p));

/** Every generated TypeScript file must parse: strip the types, then let node check the module's syntax. */
const parses = (dir) => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  for (const f of walk(dir).filter((f) => f.endsWith(".ts"))) {
    const js = stripTypeScriptTypes(readFileSync(f, "utf8"));
    const out = `${f}.check.mjs`;
    writeFileSync(out, js);
    try {
      execFileSync(process.execPath, ["--check", out], { stdio: "pipe" });
    } catch (e) {
      assert.fail(`${f} does not parse: ${e.stderr}`);
    } finally {
      rmSync(out);
    }
  }
};

describe("standalone", () => {
  it("writes a package the loader can import by name", () => {
    const cwd = mkdtempSync(join(tmp, "s-"));
    ok(cwd, "billing");
    const dir = join(cwd, "cartograph-addon-billing");
    const pkg = json(dir, "package.json");
    assert.equal(pkg.name, "cartograph-addon-billing");
    assert.equal(pkg.type, "module");
    assert.deepEqual(pkg.exports["."], { source: "./src/index.ts", types: "./src/index.ts", default: "./dist/index.js" });
    assert.ok(pkg.peerDependencies["@cartograph/core"] && pkg.peerDependencies.zod, "core and zod are peers");
    for (const f of ["src/kinds.ts", "src/rules.ts", "src/index.ts", "test/rules.test.ts", "test/package.test.ts", "README.md", "skill/SKILL.md", "tsconfig.json", "vitest.config.ts"])
      assert.ok(existsSync(join(dir, f)), f);
    assert.ok(!existsSync(join(dir, "src/tools.ts")) && !existsSync(join(dir, "src/reliability.ts")));
    const index = read(dir, "src/index.ts");
    assert.match(index, /export const cartograph: AddOnPackage = \{\n  contract: 1,\n  id: "billing",/);
    assert.match(read(dir, "src/kinds.ts"), /service: "billing.service"/);
    assert.match(read(dir, "README.md"), /"package": "cartograph-addon-billing"/);
    parses(dir);
  });

  it("adds bridges, a lens adapter and a tool on request", () => {
    const cwd = mkdtempSync(join(tmp, "s-"));
    ok(cwd, "event-store", "--kinds", "stream,projector,snapshot", "--edges", "appends:projector>stream,reads:projector>stream|snapshot", "--bridges", "--lens", "--tool", "--out", "es", "--package", "@acme/cg-event-store");
    const dir = join(cwd, "es");
    assert.equal(json(dir, "package.json").name, "@acme/cg-event-store");
    assert.ok(json(dir, "package.json").devDependencies["@cartograph/addon-reliability"]);
    const index = read(dir, "src/index.ts");
    assert.match(index, /export const eventStore = \(bridges: Bridges = \{\}\): AddOn =>/);
    assert.match(index, /options: z\.object\(\{ targets: Kinds\.optional\(\) \}\)\.strict\(\)/);
    assert.match(index, /contributes: \{ "reliability\.adapter": eventStoreReliability \}/);
    assert.match(read(dir, "src/kinds.ts"), /to: \[K\.stream, \.\.\.\(bridges\.targets \?\? \[\]\)\]/);
    assert.match(read(dir, "src/tools.ts"), /name: "event-store_summary"/);
    parses(dir);
  });

  it("links a local core and reads its contract", () => {
    const cwd = mkdtempSync(join(tmp, "s-"));
    mkdirSync(join(cwd, "core", "src"), { recursive: true });
    writeFileSync(join(cwd, "core", "src", "plugins.ts"), "export const ADDON_CONTRACT = 3;\n");
    writeFileSync(join(cwd, "core", "package.json"), JSON.stringify({ name: "@cartograph/core", dependencies: { zod: "^4.9.0" } }));
    ok(cwd, "x", "--core", "core", "--out", "x");
    assert.equal(json(cwd, "x", "package.json").devDependencies["@cartograph/core"], "file:../core");
    assert.equal(json(cwd, "x", "package.json").peerDependencies.zod, "^4.9.0");
    assert.match(read(cwd, "x", "src/index.ts"), /contract: 3,/);
  });
});

describe("monorepo", () => {
  const mono = () => {
    const root = mkdtempSync(join(tmp, "m-"));
    for (const d of ["packages/core/src", "packages/addon-kafka", "scripts", "plugins/cartograph/skills"]) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
    writeFileSync(join(root, "packages/core/src/plugins.ts"), "export const ADDON_CONTRACT = 2;\n");
    writeFileSync(join(root, "packages/core/package.json"), JSON.stringify({ name: "@cartograph/core", dependencies: { zod: "^4.6.7" } }));
    writeFileSync(
      join(root, "packages/addon-kafka/package.json"),
      JSON.stringify({ name: "@cartograph/addon-kafka", peerDependencies: { "@cartograph/core": "^0.1.0", zod: "^4.6.7" }, devDependencies: { "@cartograph/core": "*", zod: "^4.6.7", other: "1" } }),
    );
    writeFileSync(join(root, "scripts/build.mjs"), 'const PACKAGES = ["core", "addon-kafka"];\n');
    return root;
  };

  it("writes packages/addon-<id>, follows the sibling's dependencies, registers the build and the skill", () => {
    const root = mono();
    ok(join(root, "packages"), "rabbitmq", "--kinds", "exchange,queue", "--edges", "binds:exchange>queue");
    const dir = join(root, "packages", "addon-rabbitmq");
    const pkg = json(dir, "package.json");
    assert.equal(pkg.name, "@cartograph/addon-rabbitmq");
    assert.equal(pkg.private, true);
    assert.deepEqual(pkg.peerDependencies, { "@cartograph/core": "^0.1.0", zod: "^4.6.7" });
    assert.deepEqual(pkg.devDependencies, { "@cartograph/core": "*", zod: "^4.6.7" });
    assert.equal(pkg.scripts, undefined);
    assert.match(read(dir, "src/index.ts"), /contract: 2,/);
    assert.match(read(root, "scripts/build.mjs"), /const PACKAGES = \["core", "addon-kafka", "addon-rabbitmq"\];/);
    assert.ok(existsSync(join(root, "plugins/cartograph/skills/rabbitmq/SKILL.md")));
    assert.ok(!existsSync(join(dir, "tsconfig.json")), "the monorepo's own config applies");
    parses(dir);
  });

  it("refuses to overwrite, and does not list a package twice with --force", () => {
    const root = mono();
    ok(root, "a1");
    assert.match(run(root, "a1").stderr, /already exists/);
    ok(root, "a1", "--force");
    assert.equal(read(root, "scripts/build.mjs").match(/"addon-a1"/g).length, 1);
  });

  it("leaves test/package.test.ts out when the core has no loader yet", () => {
    const root = mono();
    rmSync(join(root, "packages/core/src/plugins.ts"));
    const out = ok(root, "early");
    assert.ok(!existsSync(join(root, "packages/addon-early/test/package.test.ts")));
    assert.match(out, /no add-on loader/);
  });
});

describe("input", () => {
  for (const [args, msg] of [
    [["Bad"], /not a valid add-on id/],
    [["core"], /reserved/],
    [["x", "--kinds", "a,a"], /twice/],
    [["x", "--edges", "uses:a>b"], /not one of --kinds/],
    [["x", "--kinds", "a,uses", "--edges", "uses:a>a"], /both a kind and an edge/],
    [["x", "--nope", "1"], /unknown option/],
    [[], /Usage/],
  ])
    it(`refuses ${JSON.stringify(args)}`, () => {
      const r = run(tmp, ...args);
      assert.notEqual(r.status, 0);
      assert.match(r.stderr + r.stdout, msg);
    });

  it("writes nothing with --dry-run", () => {
    const cwd = mkdtempSync(join(tmp, "d-"));
    assert.match(ok(cwd, "dry", "--dry-run"), /would write/);
    assert.deepEqual(readdirSync(cwd), []);
  });
});
