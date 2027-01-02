import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const docs = readFileSync(new URL("../src/pages/DocsPage.tsx", import.meta.url), "utf8");
const reference = readFileSync(new URL("../public/llms-full.txt", import.meta.url), "utf8");
const snippets = new Map(
  [...docs.matchAll(/const CODE_(\w+) = `([\s\S]*?)`;/g)].map((match) => [match[1]!, match[2]!]),
);

it("keeps public snippets identical to the visible examples", () => {
  for (const name of ["QUICKSTART", "EDITING", "SELFHOST", "REACT", "VUE", "ELEMENTS"]) {
    expect(reference).toContain(snippets.get(name)!);
  }
  const html = snippets.get("ELEMENTS")!;
  expect(html.match(/https:\/\/esm.sh\/@examslice\/elements@/g)).toHaveLength(2);
  expect(html).toContain('type="file"');
  expect(html).toContain("canvas.imageSrc = url");
  expect(html).toContain("unsubscribe()");
  expect(html).toContain("slicer.dispose()");
});

it("compiles standalone TypeScript, React and Vue setup examples", () => {
  // Use a separate virtual module for every snippet. Resolve sibling packages
  // from source so a clean CI checkout doesn't require their dist directories.
  const studio = resolve(import.meta.dirname, "..");
  const files = new Map<string, string>();
  const add = (name: string, code: string, lang: string) => {
    if (lang === "vue") {
      const require = createRequire(resolve(studio, "../../packages/vue/package.json"));
      const { parse, compileScript } = require("vue/compiler-sfc");
      const { descriptor, errors } = parse(code);
      expect(errors).toEqual([]);
      expect(() => compileScript(descriptor, { id: name, inlineTemplate: true })).not.toThrow();
      code = descriptor.scriptSetup.content;
    }
    files.set(resolve(studio, "test", name + (lang === "tsx" ? ".tsx" : ".ts")), code);
  };
  expect(snippets.size).toBe(10);
  for (const [name, code] of snippets) {
    if (name !== "ELEMENTS")
      add(name, code, name === "REACT" ? "tsx" : name === "VUE" ? "vue" : "ts");
  }
  for (const [index, match] of [
    ...reference.matchAll(/```(tsx?|vue)\n([\s\S]*?)\n```/g),
  ].entries()) {
    add(`llms-${index}`, match[2]!, match[1]!);
  }
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: true,
    noEmit: true,
    baseUrl: studio,
    paths: {
      "@examslice/react": ["../../packages/react/src/index.ts"],
      "@examslice/vue": ["../../packages/vue/src/index.ts"],
      vue: ["../../packages/vue/node_modules/vue"],
    },
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile;
  host.readFile = (file) => files.get(file) ?? read(file);
  const program = ts.createProgram([...files.keys()], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  expect(ts.formatDiagnostics(diagnostics, host)).toBe("");
}, 20000);
