import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AuthError, createAuthStore } from "./authStore.mjs";

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "icad-auth-"));
  return createAuthStore({ dataDir: dir });
}

test("register and login by phone and email", () => {
  const store = tempStore();
  const user = store.register({
    name: "Ada",
    phone: "13800138000",
    email: "ada@example.com",
    password: "secret123",
    organization: "CAD",
  });
  assert.equal(user.name, "Ada");
  assert.equal(user.phone, "13800138000");
  assert.equal(user.passwordHash, undefined);

  assert.equal(store.login({ identifier: "13800138000", password: "secret123" }).id, user.id);
  assert.equal(store.login({ identifier: "ada@example.com", password: "secret123" }).id, user.id);
  assert.throws(
    () => store.login({ identifier: "13800138000", password: "wrong" }),
    (error) => error instanceof AuthError && error.code === "invalid_credentials",
  );
});

test("register rejects duplicate phone and weak passwords", () => {
  const store = tempStore();
  store.register({ name: "Ada", phone: "13800138000", password: "secret123" });
  assert.throws(
    () => store.register({ name: "Bob", phone: "13800138000", password: "secret123" }),
    (error) => error.code === "phone_exists",
  );
  assert.throws(
    () => store.register({ name: "Bob", phone: "13900139000", password: "123" }),
    (error) => error.code === "weak_password",
  );
});

test("signed sessions survive verification and reject tampering", () => {
  const store = tempStore();
  const user = store.register({ name: "Ada", phone: "13800138000", password: "secret123" });
  const token = store.signSession(user);
  assert.equal(store.verifySession(token).id, user.id);
  assert.equal(store.verifySession(`${token}x`), null);
  assert.equal(store.verifySession("v1.bogus.signature"), null);
});

test("legacy icad_ prefixed keys still authenticate", () => {
  const store = tempStore();
  const user = store.register({ name: "Ada", phone: "13800138000", password: "secret123" });
  const legacyKey = `icad_${"a".repeat(48)}`;
  store.userRecord(user.id).mcpKeys = [{
    id: "legacy-key",
    name: "Legacy",
    prefix: legacyKey.slice(0, 12),
    hash: crypto.createHash("sha256").update(legacyKey).digest("hex"),
    createdAt: new Date().toISOString(),
    disabled: false,
  }];
  assert.equal(store.authenticateKey(legacyKey).id, user.id);
});

test("legacy keys without an encrypted secret ask for rotation", () => {
  const store = tempStore();
  const user = store.register({ name: "Ada", phone: "13800138000", password: "secret123" });
  const created = store.createKey(user.id, "Old");
  const record = store.userRecord(user.id).mcpKeys.find((key) => key.id === created.record.id);
  delete record.secretCipher;
  assert.equal(store.listKeys(user.id)[0].canReveal, false);
  assert.throws(
    () => store.revealKey(user.id, created.record.id),
    (error) => error.code === "key_not_recoverable",
  );
});

test("MCP keys can be created, rotated, disabled and deleted", () => {
  const store = tempStore();
  const user = store.register({ name: "Ada", phone: "13800138000", password: "secret123" });

  const created = store.createKey(user.id, "CLI");
  assert.match(created.key, /^sk-[0-9a-f]{48}$/u);
  assert.equal(created.record.prefix, created.key.slice(0, 12));
  assert.equal(store.authenticateKey(created.key).id, user.id);
  assert.equal(created.record.canReveal, true);
  assert.equal(store.revealKey(user.id, created.record.id).key, created.key);
  assert.equal(store.authenticateKey("icad_deadbeef"), null);

  const rotated = store.rotateKey(user.id, created.record.id);
  assert.notEqual(rotated.key, created.key);
  assert.equal(store.authenticateKey(created.key), null);
  assert.equal(store.authenticateKey(rotated.key).id, user.id);
  assert.equal(store.revealKey(user.id, created.record.id).key, rotated.key);
  assert.throws(
    () => store.revealKey(user.id, "missing-key"),
    (error) => error.code === "key_not_found",
  );

  store.disableKey(user.id, created.record.id);
  assert.equal(store.authenticateKey(rotated.key), null);

  assert.equal(store.listKeys(user.id).length, 1);
  store.deleteKey(user.id, created.record.id);
  assert.equal(store.listKeys(user.id).length, 0);
});
