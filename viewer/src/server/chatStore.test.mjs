import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { CHAT_CONSTANTS, createChatStore } from "./chatStore.mjs";

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "icad-chat-"));
  return { dir, store: createChatStore({ dataDir: dir }) };
}

test("chat messages persist per user and survive reloads", () => {
  const { dir, store } = tempStore();
  store.replace("user-a", [
    { id: "u-1", role: "user", text: "hello" },
    { id: "a-1", role: "assistant", kind: "ok", text: "hi" },
  ]);
  store.replace("user-b", [{ id: "u-2", role: "user", text: "other" }]);

  assert.deepEqual(store.read("user-a").messages.map((m) => m.text), ["hello", "hi"]);
  assert.deepEqual(store.read("user-b").messages.map((m) => m.text), ["other"]);

  const reloaded = createChatStore({ dataDir: dir });
  assert.equal(reloaded.read("user-a").messages.length, 2);
  assert.equal(reloaded.read("user-b").messages.length, 1);
});

test("chat store sanitizes messages and caps history", () => {
  const { store } = tempStore();
  const many = Array.from({ length: CHAT_CONSTANTS.MAX_MESSAGES + 25 }, (_, index) => ({
    id: `m-${index}`,
    role: index % 2 ? "assistant" : "user",
    text: `message ${index}`,
  }));
  many.push({ role: "system", text: "drop me" });
  const result = store.replace("user-c", many);
  assert.equal(result.messages.length, CHAT_CONSTANTS.MAX_MESSAGES);
  assert.equal(result.messages[0].text, "message 25");
  assert.ok(result.messages.every((message) => message.role !== "system"));

  const long = store.replace("user-c", [{ id: "x", role: "user", text: "y".repeat(9000) }]);
  assert.equal(long.messages[0].text.length, CHAT_CONSTANTS.MAX_TEXT_LENGTH);
});

test("chat clear empties history without touching other users", () => {
  const { store } = tempStore();
  store.replace("user-d", [{ id: "u", role: "user", text: "keep?" }]);
  store.replace("user-e", [{ id: "u", role: "user", text: "stay" }]);
  store.clear("user-d");
  assert.deepEqual(store.read("user-d").messages, []);
  assert.equal(store.read("user-e").messages.length, 1);
});
