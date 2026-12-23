// Paging of workspace lists (M6.5). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_SIZE, pageHref, pageOf } from "../../src/lib/paging.ts";

const list = Array.from({ length: 120 }, (_, i) => i + 1);

test("a page holds at most PAGE_SIZE rows and the pages together hold every row once", () => {
  const seen = [];
  for (let p = 1; p <= 3; p++) { const page = pageOf(list, String(p)); assert.ok(page.rows.length <= PAGE_SIZE); seen.push(...page.rows); }
  assert.deepEqual(seen, list);
  assert.deepEqual([pageOf(list, "1").pages, pageOf(list, "1").total, pageOf(list, "3").rows.length], [3, 120, 20]);
});

test("an unusable page number falls back, a number past the end is the last page, an empty list has one empty page", () => {
  for (const raw of [undefined, "", "0", "-2", "abc", "1.5"]) assert.equal(pageOf(list, raw).page, 1);
  assert.equal(pageOf(list, undefined, "last").page, 3);
  assert.equal(pageOf(list, "2", "last").page, 2);
  assert.equal(pageOf(list, "99").page, 3);
  assert.deepEqual(pageOf([], "4"), { page: 1, pages: 1, pageSize: PAGE_SIZE, total: 0, rows: [] });
});

test("the address of another page keeps the other parameters and drops the number for page one", () => {
  const href = pageHref("/dashboard/outlets", { gerai: "2", kontrak: "3", kosong: "", daftar: ["a", "b"] }, "kontrak", "kontrak");
  assert.equal(href(1), "/dashboard/outlets?gerai=2&daftar=a#kontrak");
  assert.equal(href(4), "/dashboard/outlets?gerai=2&daftar=a&kontrak=4#kontrak");
  assert.equal(pageHref("/x", {}, "p")(1), "/x");
});
