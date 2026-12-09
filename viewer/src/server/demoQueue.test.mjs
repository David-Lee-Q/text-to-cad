import test from "node:test";
import assert from "node:assert/strict";

import { createDemoQueue } from "./demoQueue.mjs";

test("enqueue then drain returns commands for that user only", () => {
  const queue = createDemoQueue();
  const first = queue.enqueue("u1", [{ type: "open", file: "a.step" }]);
  assert.equal(first.length, 1);
  assert.equal(queue.drain("u1").length, 1);
  assert.equal(queue.drain("u1").length, 0);
  assert.equal(queue.drain("u2").length, 0);
});

test("caps queued commands per user", () => {
  const queue = createDemoQueue({ maxPerUser: 3 });
  queue.enqueue("u1", Array.from({ length: 5 }, (_, index) => ({ type: "fit", index })));
  assert.equal(queue.drain("u1").length, 3);
});

test("expired commands are pruned on drain", () => {
  const queue = createDemoQueue({ ttlMs: 1 });
  queue.enqueue("u1", [{ type: "fit" }]);
  const wait = Date.now() + 5;
  while (Date.now() < wait) {}
  assert.equal(queue.drain("u1").length, 0);
});

test("stores the latest execution report", () => {
  const queue = createDemoQueue();
  queue.report("u1", { commandId: "c1", ok: true });
  assert.equal(queue.lastReport("u1").commandId, "c1");
  assert.equal(queue.lastReport("u1").ok, true);
  assert.equal(queue.lastReport("u2"), null);
});
