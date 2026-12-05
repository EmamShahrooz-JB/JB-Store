import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = fileURLToPath(new URL("..", import.meta.url));
const tmp = mkdtempSync(join(root, "node_modules/.jb-icons-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
function compile(source, target) {
  const code = ts.transpileModule(readFileSync(join(root, source), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
    .replaceAll('"@/lib/material-symbols.generated"', '"./material-symbols.generated.cjs"')
    .replaceAll('"./material-symbols.generated"', '"./material-symbols.generated.cjs"')
    .replaceAll('"./Icon"', '"./Icon.cjs"')
    .replaceAll('"@/lib/format"', '"./format.cjs"');
  writeFileSync(join(tmp, target), code);
  return require(join(tmp, target));
}
const { MATERIAL_SYMBOLS, MATERIAL_FILLED, ICON_ALIASES } = compile("src/lib/material-symbols.generated.ts", "material-symbols.generated.cjs");
const { Icon, hasIcon } = compile("src/components/Icon.tsx", "Icon.cjs");
compile("src/lib/format.ts", "format.cjs");
const { Stars } = compile("src/components/Stars.tsx", "Stars.cjs");
const { categoryIcon } = compile("src/lib/category-icons.ts", "category-icons.cjs");
const { NAV } = compile("src/components/admin/nav.ts", "nav.cjs");
const manifest = JSON.parse(readFileSync(join(root, "vendor/material-symbols/manifest.json"), "utf8"));
const render = (name, props = {}) => renderToStaticMarkup(React.createElement(Icon, { name, ...props }));

for (const [alias, official] of Object.entries(ICON_ALIASES)) {
  test(`official local icon: ${alias} → ${official}`, () => {
    assert.ok(hasIcon(alias));
    assert.ok(MATERIAL_SYMBOLS[official]);
    const html = render(alias);
    assert.ok(html.includes(`data-material-icon="${official}"`));
    assert.ok(html.includes('fill="currentColor"'));
    assert.ok(html.includes('aria-hidden="true"'));
    assert.ok(!/stroke=|https?:|<script|<image|<use/.test(html));
  });
}

test("all upstream source files retain their recorded SHA-256", () => {
  assert.equal(manifest.revision, "10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7");
  assert.equal(manifest.files.length, 96);
  for (const file of manifest.files) {
    const bytes = readFileSync(join(root, "vendor/material-symbols/svg", file.file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
    const name = file.file.replace("_24px.svg", "").replace("_fill1", "");
    const icon = file.file.includes("_fill1_") ? MATERIAL_FILLED[name] : MATERIAL_SYMBOLS[name];
    for (const d of icon.paths) assert.ok(bytes.toString().includes(`d="${d}"`), file.file);
  }
  assert.match(readFileSync(join(root, "vendor/material-symbols/LICENSE"), "utf8"), /Apache License/);
});

test("filled favourites and stars use official filled variants", () => {
  assert.notEqual(render("heart"), render("heart", { filled: true }));
  assert.notEqual(render("star"), render("star", { filled: true }));
  for (const symbol of Object.keys(MATERIAL_FILLED)) assert.ok(MATERIAL_SYMBOLS[symbol]);
});

test("unknown and prototype-property names cannot select arbitrary paths", () => {
  for (const name of ["constructor", "toString", "__proto__", "does-not-exist", "<script>", null, undefined]) assert.equal(hasIcon(name), false);
  assert.equal(render("<script>"), render("question"));
});

for (const [name, icon] of [["گیفت کارت استیم", "gaming"], ["اشتراک اسپاتیفای", "music"], ["اشتراک نتفلیکس", "video"], ["هوش مصنوعی", "sparkle"], ["نرم افزار", "software"], ["دوره آموزشی", "education"], ["گیفت کارت", "gift"], ["خدمات ابری", "cloud"], ["اشتراک ماهانه", "refresh"], ["دسته جدید", "category"]]) {
  test(`category meaning: ${name}`, () => assert.equal(categoryIcon(null, name), icon));
}

test("legacy emoji categories become Material glyphs, never raw emoji", () => {
  assert.equal(categoryIcon("🎮", "دسته جدید"), "gaming");
  assert.equal(categoryIcon("unknown", "دسته جدید"), "category");
  assert.equal(categoryIcon("cloud", "دسته جدید"), "cloud");
});

test("all admin navigation entries resolve to available symbols", () => {
  for (const group of NAV) for (const entry of group.items) assert.ok(hasIcon(entry.icon), entry.path);
  const items = NAV.flatMap(g => g.items);
  for (const [path, icon] of [["/orders", "orders"], ["/refunds", "refund"], ["/payments", "payments"], ["/inventory", "inventory"], ["/brands", "brands"], ["/audit", "audit"]]) assert.equal(items.find(i => i.path === path).icon, icon);
});

test("fractional ratings preserve RTL clipping and accessible label", () => {
  const html = renderToStaticMarkup(React.createElement(Stars, { value: 3.5 }));
  assert.ok(html.includes("right-0"));
  assert.ok(html.includes("width:50%"));
  assert.ok(html.includes("aria-label="));
  assert.equal((html.match(/data-material-icon="star"/g) || []).length, 10);
});

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
}
test("all literal Icon usages resolve; only chart components retain bespoke SVG", () => {
  for (const path of files(join(root, "src")).filter(p => p.endsWith(".tsx"))) {
    const text = readFileSync(path, "utf8");
    const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        if (node.tagName.getText(ast) === "svg") assert.ok(path.endsWith("/components/Icon.tsx") || path.endsWith("/components/admin/kit.tsx"), path);
        if (node.tagName.getText(ast) === "Icon") {
          const name = node.attributes.properties.find(p => p.name?.getText(ast) === "name");
          if (name?.initializer && ts.isStringLiteral(name.initializer)) assert.ok(hasIcon(name.initializer.text), `${path}: ${name.initializer.text}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
});

test("native select arrow also uses official Material geometry", () => {
  const css = readFileSync(join(root, "src/lib/material-symbols.generated.css"), "utf8");
  const encoded = css.match(/data:image\/svg\+xml,([^"\n]+)/)[1];
  const svg = decodeURIComponent(encoded);
  for (const d of MATERIAL_SYMBOLS.expand_more.paths) assert.ok(svg.includes(d));
  const global = readFileSync(join(root, "src/app/globals.css"), "utf8");
  assert.ok(global.includes("background-image: var(--jb-select-chevron)"));
  assert.ok(!global.includes("data:image/svg+xml"));
});
