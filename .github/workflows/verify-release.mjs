import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const read = (file) => readFileSync(file, "utf8");
const manifest = (pkg) => JSON.parse(read(`packages/${pkg}/package.json`));
const { version } = manifest("examslice");
const archiveDir = process.argv[2];
const summary = read("apps/studio/public/llms.txt");
const reference = read("apps/studio/public/llms-full.txt");
assert.equal(summary.match(/Official npm Packages \(v([^)]+)\)/)?.[1], version, "llms.txt release");
assert.equal(reference.match(/Latest Release: v(\S+)/)?.[1], version, "llms-full.txt release");

const rootNotice = read("NOTICE");

const collectExportTargets = (value, targets = []) => {
  if (typeof value === "string") {
    targets.push(value);
  } else if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      collectExportTargets(nested, targets);
    }
  }
  return targets;
};

const packages = ["core", "webgpu", "examslice", "react", "vue", "elements"];
for (const pkg of packages) {
  const name = pkg === "examslice" ? pkg : "@examslice/" + pkg;
  const actual = manifest(pkg);
  assert.equal(actual.name, name, pkg);
  assert.equal(actual.version, version, name);
  assert.ok(!actual.private, name + " is private");
  assert.equal(read(`packages/${pkg}/NOTICE`), rootNotice, `Out-of-sync NOTICE in packages/${pkg}`);
  assert.ok(reference.includes("| `" + name + "` | " + version + " |"), "Stale package row for " + name);
  if (!archiveDir) continue;
  const filename = name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz";
  const archivePath = join(archiveDir, filename);
  const packed = JSON.parse(execFileSync("tar", ["-xOf", archivePath, "package/package.json"], { encoding: "utf8" }));
  assert.equal(packed.name, name, filename);
  assert.equal(packed.version, version, filename);
  const entries = new Set(
    execFileSync("tar", ["-tzf", archivePath], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean),
  );
  assert.ok(entries.has("package/LICENSE"), `Missing package/LICENSE in ${filename}`);
  assert.ok(entries.has("package/NOTICE"), `Missing package/NOTICE in ${filename}`);
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const deps = packed[field];
    if (!deps || typeof deps !== "object") continue;
    for (const [dep, range] of Object.entries(deps)) {
      assert.ok(
        typeof range === "string" && !range.startsWith("workspace:"),
        `Unresolved workspace protocol in ${filename} ${field}.${dep}: ${String(range)}`,
      );
    }
  }
  const declaredTargets = new Set([
    ...collectExportTargets(packed.exports),
    ...(typeof packed.main === "string" ? [packed.main] : []),
    ...(typeof packed.module === "string" ? [packed.module] : []),
    ...(typeof packed.types === "string" ? [packed.types] : []),
  ]);
  for (const target of declaredTargets) {
    const entry = "package/" + target.replace(/^\.\//, "");
    assert.ok(entries.has(entry), `Missing declared export target ${entry} in ${filename}`);
  }
}
for (const file of ["apps/studio/public/llms-full.txt", "apps/studio/src/pages/DocsPage.tsx"]) {
  const pins = [...read(file).matchAll(/esm\.sh\/@examslice\/elements@([^/"?\s]+)/g)];
  assert.ok(pins.length >= 2, "Missing Elements CDN imports in " + file);
  for (const [, pin] of pins) assert.equal(pin, version, file);
}
if (archiveDir) {
  assert.equal(readdirSync(archiveDir).filter(file => file.endsWith(".tgz")).length, packages.length);
}
console.log(version);
