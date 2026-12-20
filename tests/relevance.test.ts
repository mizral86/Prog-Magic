import { test } from "node:test";
import assert from "node:assert/strict";
import { relevance } from "../src/scryfall";

test("il nome esatto viene prima di una faccia con lo stesso nome", () => {
  const bolt = relevance({ name: "Lightning Bolt" }, "lightning bolt");
  const emeritus = relevance({ name: "Emeritus of Conflict // Lightning Bolt" }, "lightning bolt");
  assert.ok(bolt > emeritus);
  assert.ok(emeritus > relevance({ name: "Lightning Axe" }, "lightning bolt"));
});
