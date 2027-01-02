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

const packages = ["core", "webgpu", "examslice", "react", "vue", "elements"];
for (const pkg of packages) {
  const name = pkg === "examslice" ? pkg : "@examslice/" + pkg;
  const actual = manifest(pkg);
  assert.equal(actual.name, name, pkg);
  assert.equal(actual.version, version, name);
  assert.ok(!actual.private, name + " is private");
  assert.ok(reference.includes("| `" + name + "` | " + version + " |"), "Stale package row for " + name);
  if (!archiveDir) continue;
  const filename = name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz";
  const packed = JSON.parse(execFileSync("tar", ["-xOf", join(archiveDir, filename), "package/package.json"], { encoding: "utf8" }));
  assert.equal(packed.name, name, filename);
  assert.equal(packed.version, version, filename);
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
