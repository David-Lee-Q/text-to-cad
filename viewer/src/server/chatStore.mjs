import fs from "node:fs";
import path from "node:path";

const MAX_MESSAGES = 200;
const MAX_TEXT_LENGTH = 8000;
const MAX_ID_LENGTH = 80;
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const ROLES = new Set(["user", "assistant"]);
const KINDS = new Set(["text", "ok", "error"]);

function ensureDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function writeJsonFileAtomic(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryPath, filePath);
}

function sanitizeMessage(message, index) {
  if (!message || typeof message !== "object") {
    return null;
  }
  const role = ROLES.has(message.role) ? message.role : "";
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!role || !text) {
    return null;
  }
  const kind = KINDS.has(message.kind) ? message.kind : "text";
  const rawId = typeof message.id === "string" ? message.id.trim().slice(0, MAX_ID_LENGTH) : "";
  return {
    id: rawId || `m-${index}`,
    role,
    kind,
    text: text.slice(0, MAX_TEXT_LENGTH),
  };
}

export function createChatStore({ dataDir, now = () => Date.now() } = {}) {
  if (!dataDir) {
    throw new Error("createChatStore requires dataDir");
  }
  const rootDir = path.join(path.resolve(dataDir), "chats");
  ensureDirectory(rootDir);

  function filePathFor(userId) {
    const id = String(userId || "");
    if (!USER_ID_PATTERN.test(id)) {
      throw new Error("Invalid chat store user id");
    }
    return path.join(rootDir, `${id}.json`);
  }

  function read(userId) {
    try {
      const payload = JSON.parse(fs.readFileSync(filePathFor(userId), "utf8"));
      const messages = Array.isArray(payload?.messages)
        ? payload.messages.map(sanitizeMessage).filter(Boolean)
        : [];
      return { messages, updatedAt: payload?.updatedAt || "" };
    } catch {
      return { messages: [], updatedAt: "" };
    }
  }

  function replace(userId, messages) {
    const list = Array.isArray(messages) ? messages : [];
    const sanitized = list
      .map(sanitizeMessage)
      .filter(Boolean)
      .slice(-MAX_MESSAGES);
    const updatedAt = new Date(now()).toISOString();
    writeJsonFileAtomic(filePathFor(userId), { messages: sanitized, updatedAt });
    return { messages: sanitized, updatedAt };
  }

  function clear(userId) {
    try {
      fs.unlinkSync(filePathFor(userId));
    } catch {
      // Clearing an already-empty conversation is a no-op.
    }
    return { messages: [], updatedAt: "" };
  }

  return { dataDir: rootDir, read, replace, clear };
}

export const CHAT_CONSTANTS = { MAX_MESSAGES, MAX_TEXT_LENGTH };
