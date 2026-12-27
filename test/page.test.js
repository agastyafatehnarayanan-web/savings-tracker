// Checks that the page and its scripts still fit together. Run them with:  node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const at = (file) => path.join(__dirname, "..", file);
const read = (file) => fs.readFileSync(at(file), "utf8");
const page = read("index.html");
const all = (text, pattern) => [...text.matchAll(pattern)].map(([, what]) => what);
const ids = all(page, /\sid="([^"]+)"/g);

test("everything app.js looks for is on the page, once", () => {
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  const app = read("js/app.js");
  const wanted = all(app, /\$\("([^"]+)"\)/g);
  for (const list of all(app, /for \(const id of \[([^\]]+)\]\)/g)) wanted.push(...all(list, /"([^"]+)"/g));
  assert.ok(wanted.length > 150);
  assert.deepEqual([...new Set(wanted)].filter((id) => !ids.includes(id)), []);
});

test("every label, link and button on the page points at something", () => {
  const targets = [...all(page, /\s(?:for|aria-labelledby|aria-describedby|aria-controls|data-close)="([^"]+)"/g).flatMap((list) => list.split(" ")), ...all(page, /\shref="#([^"]+)"/g)];
  assert.ok(targets.length > 20);
  assert.deepEqual(targets.filter((id) => !ids.includes(id)), []);
});

test("the copy that opens with no internet has every file the page uses", () => {
  const kept = all(read("sw.js").match(/const FILES = \[(.+)\];/)[1], /"([^"]+)"/g);
  for (const file of kept) assert.ok(file === "./" || fs.existsSync(at(file)), file);
  const used = all(page, /<(?:script|link|img)\b[^>]*?\s(?:src|href)="(?!https?:|data:|#)([^"]+)"/g);
  assert.ok(used.includes("js/sync.js") && used.includes("style.css"));
  assert.deepEqual(used.filter((file) => !kept.includes(file)), []);
});
