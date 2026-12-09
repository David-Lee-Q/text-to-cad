import test from "node:test";
import assert from "node:assert/strict";

import { parseDemoInstructionLocally, parseDemoInstruction } from "./demoIntent.mjs";

test("parses an ordered Chinese demo instruction", () => {
  const actions = parseDemoInstructionLocally("打开 turbine.glb，切换到线框，旋转 90 度，截图");
  assert.deepEqual(actions, [
    { type: "open", file: "turbine.glb" },
    { type: "display", mode: "wireframe" },
    { type: "rotate", angle: 90 },
    { type: "screenshot" }
  ]);
});

test("parses projection, preview and theme commands", () => {
  const actions = parseDemoInstructionLocally("正射投影；进入预览；深色主题");
  assert.deepEqual(actions, [
    { type: "projection", projection: "orthographic" },
    { type: "preview", enabled: true },
    { type: "theme", value: "dark" }
  ]);
});

test("parses English commands", () => {
  const actions = parseDemoInstructionLocally("open gear.step, switch to wireframe, rotate -45, fit view");
  assert.deepEqual(actions, [
    { type: "open", file: "gear.step" },
    { type: "display", mode: "wireframe" },
    { type: "rotate", angle: -45 },
    { type: "fit" }
  ]);
});

test("falls back to the local parser without an API key", async () => {
  const result = await parseDemoInstruction("打开 a.step 并截图", { apiKey: "" });
  assert.equal(result.source, "local");
  assert.deepEqual(result.actions, [{ type: "open", file: "a.step" }, { type: "screenshot" }]);
});
