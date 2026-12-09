import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PHONE_PATTERN = /^1[3-9]\d{9}$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 200;
const MAX_NAME_LENGTH = 30;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MCP_KEY_PREFIX = "sk-";
const LEGACY_MCP_KEY_PREFIXES = ["icad_"];
const MCP_KEY_LIMIT = 10;
const MCP_KEY_TOUCH_INTERVAL_MS = 60 * 1000;

export class AuthError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

function ensureDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJsonFile(filePath, fallback) {
  try {
    const text = fs.readFileSync(filePath, "utf8");
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function writeJsonFileAtomic(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temporaryPath, filePath);
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function deriveKeyCipherKey(signingSecret) {
  return crypto.createHash("sha256").update("icad-mcp-key-v1").update(signingSecret).digest();
}

function encryptKeySecret(rawKey, signingSecret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKeyCipherKey(signingSecret), iv);
  const encrypted = Buffer.concat([cipher.update(rawKey, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

function decryptKeySecret(payload, signingSecret) {
  const parts = String(payload || "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new AuthError("key_not_recoverable", "This key cannot be revealed", 409);
  }
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKeyCipherKey(signingSecret), Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new AuthError("key_not_recoverable", "This key cannot be revealed", 409);
  }
}

function hashSecret(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function derivePasswordHash(password, saltHex) {
  return crypto.scryptSync(String(password), Buffer.from(saltHex, "hex"), 64).toString("hex");
}

function passwordsMatch(password, record) {
  const candidate = crypto.scryptSync(String(password), Buffer.from(record.passwordSalt, "hex"), 64);
  const expected = Buffer.from(record.passwordHash, "hex");
  if (candidate.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidate, expected);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/gu, "");
}

function sanitizeUser(user) {
  if (!user) {
    return null;
  }
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email || "",
    organization: user.organization || "",
    createdAt: user.createdAt,
  };
}

function sanitizeKey(record) {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    createdAt: record.createdAt,
    rotatedAt: record.rotatedAt || "",
    lastUsedAt: record.lastUsedAt || "",
    disabled: Boolean(record.disabled),
    canReveal: Boolean(record.secretCipher),
  };
}

function validateRegistration({ name, phone, email, password }) {
  const trimmedName = String(name || "").trim();
  if (!trimmedName || trimmedName.length > MAX_NAME_LENGTH) {
    throw new AuthError("invalid_name", `Name must be 1-${MAX_NAME_LENGTH} characters`);
  }
  const normalizedPhone = normalizePhone(phone);
  if (!PHONE_PATTERN.test(normalizedPhone)) {
    throw new AuthError("invalid_phone", "Enter a valid 11-digit mobile number");
  }
  const normalizedEmail = normalizeEmail(email);
  if (normalizedEmail && !EMAIL_PATTERN.test(normalizedEmail)) {
    throw new AuthError("invalid_email", "Enter a valid email address");
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError("weak_password", `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError("weak_password", `Password must be at most ${MAX_PASSWORD_LENGTH} characters`);
  }
  return { trimmedName, normalizedPhone, normalizedEmail };
}

export function createAuthStore({ dataDir, now = () => Date.now() } = {}) {
  if (!dataDir) {
    throw new Error("createAuthStore requires dataDir");
  }
  const resolvedDataDir = path.resolve(dataDir);
  ensureDirectory(resolvedDataDir);
  const usersFile = path.join(resolvedDataDir, "users.json");
  const secretFile = path.join(resolvedDataDir, "session-secret");

  let secretHex;
  try {
    secretHex = fs.readFileSync(secretFile, "utf8").trim();
  } catch {
    secretHex = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, `${secretHex}\n`, { mode: 0o600 });
  }
  if (!/^[0-9a-f]{64,}$/u.test(secretHex)) {
    throw new Error("Invalid session secret file");
  }
  const signingSecret = Buffer.from(secretHex, "hex");

  const state = readJsonFile(usersFile, { users: [] });
  if (!Array.isArray(state.users)) {
    state.users = [];
  }

  function persist() {
    writeJsonFileAtomic(usersFile, state);
  }

  function findByPhone(phone) {
    return state.users.find((user) => user.phone === phone) || null;
  }

  function findByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) {
      return null;
    }
    return state.users.find((user) => normalizeEmail(user.email) === normalized) || null;
  }

  function findById(id) {
    return state.users.find((user) => user.id === id) || null;
  }

  function register({ name, phone, email, password, organization } = {}) {
    const { trimmedName, normalizedPhone, normalizedEmail } = validateRegistration({ name, phone, email, password });
    if (findByPhone(normalizedPhone)) {
      throw new AuthError("phone_exists", "This mobile number is already registered", 409);
    }
    if (normalizedEmail && findByEmail(normalizedEmail)) {
      throw new AuthError("email_exists", "This email address is already registered", 409);
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const user = {
      id: crypto.randomUUID(),
      name: trimmedName,
      phone: normalizedPhone,
      email: normalizedEmail,
      organization: String(organization || "").trim(),
      passwordSalt: salt,
      passwordHash: derivePasswordHash(password, salt),
      createdAt: new Date(now()).toISOString(),
      mcpKeys: [],
    };
    state.users.push(user);
    persist();
    return sanitizeUser(user);
  }

  function login({ identifier, password } = {}) {
    const rawIdentifier = String(identifier || "").trim();
    if (!rawIdentifier || typeof password !== "string" || !password) {
      throw new AuthError("invalid_credentials", "Invalid account or password", 401);
    }
    const digits = normalizePhone(rawIdentifier);
    const user = (PHONE_PATTERN.test(digits) ? findByPhone(digits) : null)
      || (rawIdentifier.includes("@") ? findByEmail(rawIdentifier) : null);
    if (!user || !passwordsMatch(password, user)) {
      throw new AuthError("invalid_credentials", "Invalid account or password", 401);
    }
    return sanitizeUser(user);
  }

  function signSession(user) {
    const issuedAt = now();
    const payload = { sub: user.id, iat: issuedAt, exp: issuedAt + SESSION_TTL_MS };
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const signature = crypto.createHmac("sha256", signingSecret).update(encoded).digest("base64url");
    return `v1.${encoded}.${signature}`;
  }

  function verifySession(token) {
    const text = String(token || "");
    if (!text.startsWith("v1.")) {
      return null;
    }
    const parts = text.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const [, encoded, signature] = parts;
    const expected = crypto.createHmac("sha256", signingSecret).update(encoded).digest("base64url");
    const providedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      return null;
    }
    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(encoded));
    } catch {
      return null;
    }
    if (!payload || typeof payload.sub !== "string" || typeof payload.exp !== "number" || payload.exp <= now()) {
      return null;
    }
    const user = findById(payload.sub);
    return user ? sanitizeUser(user) : null;
  }

  function userForSession(token) {
    return verifySession(token);
  }

  function userRecord(id) {
    return findById(id);
  }

  function listKeys(userId) {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    return (user.mcpKeys || []).map(sanitizeKey);
  }

  function createKey(userId, name = "") {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    user.mcpKeys = Array.isArray(user.mcpKeys) ? user.mcpKeys : [];
    const activeCount = user.mcpKeys.filter((key) => !key.disabled).length;
    if (activeCount >= MCP_KEY_LIMIT) {
      throw new AuthError("key_limit", `At most ${MCP_KEY_LIMIT} active keys are allowed`, 409);
    }
    const rawKey = `${MCP_KEY_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
    const record = {
      id: crypto.randomUUID(),
      name: String(name || "").trim().slice(0, 40) || `Key ${activeCount + 1}`,
      prefix: rawKey.slice(0, 12),
      hash: hashSecret(rawKey),
      secretCipher: encryptKeySecret(rawKey, signingSecret),
      createdAt: new Date(now()).toISOString(),
      rotatedAt: "",
      lastUsedAt: "",
      disabled: false,
    };
    user.mcpKeys.push(record);
    persist();
    return { key: rawKey, record: sanitizeKey(record) };
  }

  function rotateKey(userId, keyId) {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    const record = (user.mcpKeys || []).find((key) => key.id === keyId);
    if (!record) {
      throw new AuthError("key_not_found", "API key not found", 404);
    }
    const rawKey = `${MCP_KEY_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
    record.hash = hashSecret(rawKey);
    record.secretCipher = encryptKeySecret(rawKey, signingSecret);
    record.prefix = rawKey.slice(0, 12);
    record.rotatedAt = new Date(now()).toISOString();
    record.lastUsedAt = "";
    record.disabled = false;
    persist();
    return { key: rawKey, record: sanitizeKey(record) };
  }

  function revealKey(userId, keyId) {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    const record = (user.mcpKeys || []).find((key) => key.id === keyId);
    if (!record) {
      throw new AuthError("key_not_found", "API key not found", 404);
    }
    if (!record.secretCipher) {
      throw new AuthError("key_not_recoverable", "This key was created before reveal support. Rotate it to view the new key.", 409);
    }
    return { key: decryptKeySecret(record.secretCipher, signingSecret), record: sanitizeKey(record) };
  }

  function disableKey(userId, keyId) {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    const record = (user.mcpKeys || []).find((key) => key.id === keyId);
    if (!record) {
      throw new AuthError("key_not_found", "API key not found", 404);
    }
    record.disabled = true;
    persist();
    return sanitizeKey(record);
  }

  function deleteKey(userId, keyId) {
    const user = findById(userId);
    if (!user) {
      throw new AuthError("unauthorized", "Authentication required", 401);
    }
    const before = (user.mcpKeys || []).length;
    user.mcpKeys = (user.mcpKeys || []).filter((key) => key.id !== keyId);
    if (user.mcpKeys.length === before) {
      throw new AuthError("key_not_found", "API key not found", 404);
    }
    persist();
    return { ok: true };
  }

  function authenticateKey(rawKey) {
    const text = String(rawKey || "").trim();
    const hasKnownPrefix = text.startsWith(MCP_KEY_PREFIX)
      || LEGACY_MCP_KEY_PREFIXES.some((prefix) => text.startsWith(prefix));
    if (!hasKnownPrefix) {
      return null;
    }
    const digest = hashSecret(text);
    for (const user of state.users) {
      for (const key of user.mcpKeys || []) {
        if (key.disabled || key.hash !== digest) {
          continue;
        }
        const lastUsed = key.lastUsedAt ? Date.parse(key.lastUsedAt) : 0;
        if (!lastUsed || now() - lastUsed > MCP_KEY_TOUCH_INTERVAL_MS) {
          key.lastUsedAt = new Date(now()).toISOString();
          persist();
        }
        return sanitizeUser(user);
      }
    }
    return null;
  }

  return {
    dataDir: resolvedDataDir,
    register,
    login,
    signSession,
    verifySession,
    userForSession,
    userRecord,
    listKeys,
    createKey,
    rotateKey,
    revealKey,
    disableKey,
    deleteKey,
    authenticateKey,
  };
}

export const AUTH_CONSTANTS = {
  PHONE_PATTERN,
  EMAIL_PATTERN,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_NAME_LENGTH,
  SESSION_TTL_MS,
  MCP_KEY_PREFIX,
  MCP_KEY_LIMIT,
};
