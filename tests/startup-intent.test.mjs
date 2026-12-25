/* Manifest shortcuts land on the app with a query string ("./?view=watch").
   This turns that query into a route the app already understands, so a long-press
   on the launcher icon opens the right screen instead of the default one.
   Pure functions: no DOM, no router, table-driven. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

const api = () => {
  const { XR, load } = createXR();
  load("src/application/services/startup-intent.js");
  return XR.resolve("app.startupIntent");
};

test("startup-intent: a known view becomes a path", () => {
  const { parse } = api();
  assert.equal(parse("?view=watch").path, "/watch");
  assert.equal(parse("?view=library").path, "/library");
  assert.equal(parse("?view=history").path, "/history");
});

test("startup-intent: shuffle is a flag, not a view", () => {
  const { parse } = api();
  const intent = parse("?shuffle=1");
  assert.equal(intent.shuffle, true);
  assert.equal(intent.path, null, "a flag alone does not change the screen");
});

test("startup-intent: an unknown or hostile value is ignored, not followed", () => {
  const { parse } = api();
  assert.equal(parse("?view=../../etc/passwd").path, null);
  assert.equal(parse("?view=javascript:alert(1)").path, null);
  assert.equal(parse("?view=").path, null);
  assert.equal(parse("").path, null);
  assert.equal(parse("?nothing=here").path, null);
});

test("startup-intent: view + shuffle together", () => {
  const { parse } = api();
  const intent = parse("?view=watch&shuffle=1");
  assert.equal(intent.path, "/watch");
  assert.equal(intent.shuffle, true);
});

test("startup-intent: only the manifest's own shortcuts are allowed", () => {
  const { ALLOWED_VIEWS } = api();
  assert.deepEqual([...ALLOWED_VIEWS].sort(), ["history", "library", "watch"]);
});
