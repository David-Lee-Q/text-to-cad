import { randomBytes } from "node:crypto";

import { AuthError } from "./authStore.mjs";
import { MCP_TOOLS, SERVER_NAME, SERVER_VERSION, handleMcpRequest } from "./mcpTools.mjs";
import { sendJson } from "./httpHandlers.mjs";

const SESSION_COOKIE = "icad_session";
const MAX_BODY_BYTES = 64 * 1024;
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const REGISTER_WINDOW_MS = 60 * 1000;
const REGISTER_MAX_ATTEMPTS = 10;
const VIEWER_LOGIN_TTL_MS = 2 * 60 * 1000;

function readJsonBody(req, { limitBytes = MAX_BODY_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new AuthError("payload_too_large", "Request body is too large", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new AuthError("invalid_json", "Request body must be valid JSON", 400));
      }
    });
    req.on("error", reject);
  });
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) {
      continue;
    }
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(value);
    }
  }
  return cookies;
}

function requestIsSecure(req) {
  const forwarded = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  return forwarded.split(",")[0].trim() === "https" || Boolean(req.socket?.encrypted);
}

function sessionCookie(token, req, { maxAgeSeconds = 7 * 24 * 60 * 60 } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (requestIsSecure(req)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function clearSessionCookie(req) {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (requestIsSecure(req)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket?.remoteAddress || "unknown";
}

function createRateLimiter() {
  const buckets = new Map();
  return function check(key, maxAttempts, windowMs) {
    const current = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || current >= bucket.resetAt) {
      buckets.set(key, { count: 1, resetAt: current + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= maxAttempts;
  };
}

export function createAuthApiMiddleware({ store, chatStore, demoQueue, mcpRuntime, mcpStatus = {} } = {}) {
  const viewerLogins = new Map();

  function pruneViewerLogins() {
    const now = Date.now();
    for (const [token, record] of viewerLogins) {
      if (!record || record.expiresAt <= now) {
        viewerLogins.delete(token);
      }
    }
  }

  function createViewerLogin(user, { file = "", dir = "" } = {}) {
    pruneViewerLogins();
    const token = randomBytes(32).toString("base64url");
    viewerLogins.set(token, {
      session: store.signSession(user),
      file: String(file || ""),
      dir: String(dir || ""),
      expiresAt: Date.now() + VIEWER_LOGIN_TTL_MS
    });
    return {
      path: `/api/auth/mcp-login?token=${encodeURIComponent(token)}`,
      expiresInSeconds: Math.round(VIEWER_LOGIN_TTL_MS / 1000)
    };
  }

  if (mcpRuntime && typeof mcpRuntime === "object") {
    mcpRuntime.createViewerLogin = createViewerLogin;
  }
  if (!store) {
    throw new Error("createAuthApiMiddleware requires store");
  }
  const rateLimit = createRateLimiter();

  function currentUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE] || "";
    return token ? store.verifySession(token) : null;
  }

  function withUser(req, res, handler) {
    const user = currentUser(req);
    if (!user) {
      sendJson(res, 401, { error: "Authentication required", code: "unauthorized" });
      return;
    }
    return handler(user);
  }

  async function handleAuthRoute(req, res, pathname) {
    const method = String(req.method || "GET").toUpperCase();
    if (pathname === "/api/auth/register") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to register", code: "method_not_allowed" });
        return;
      }
      if (!rateLimit(`register:${clientIp(req)}`, REGISTER_MAX_ATTEMPTS, REGISTER_WINDOW_MS)) {
        sendJson(res, 429, { error: "Too many attempts. Try again later.", code: "rate_limited" });
        return;
      }
      const body = await readJsonBody(req);
      if (body.agreement !== true) {
        sendJson(res, 400, { error: "Please accept the service agreement", code: "agreement_required" });
        return;
      }
      if (body.confirmPassword !== undefined && body.confirmPassword !== body.password) {
        sendJson(res, 400, { error: "Passwords do not match", code: "password_mismatch" });
        return;
      }
      const user = store.register(body);
      res.setHeader("set-cookie", sessionCookie(store.signSession(user), req));
      sendJson(res, 201, { user });
      return;
    }
    if (pathname === "/api/auth/login") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to sign in", code: "method_not_allowed" });
        return;
      }
      const body = await readJsonBody(req);
      const identifier = String(body.identifier || "").trim();
      if (!rateLimit(`login:${clientIp(req)}:${identifier.toLowerCase()}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS)) {
        sendJson(res, 429, { error: "Too many attempts. Try again later.", code: "rate_limited" });
        return;
      }
      const user = store.login(body);
      res.setHeader("set-cookie", sessionCookie(store.signSession(user), req));
      sendJson(res, 200, { user });
      return;
    }
    if (pathname === "/api/auth/logout") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to sign out", code: "method_not_allowed" });
        return;
      }
      res.setHeader("set-cookie", clearSessionCookie(req));
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === "/api/auth/mcp-login") {
      if (method !== "GET") {
        res.setHeader("allow", "GET");
        sendJson(res, 405, { error: "Use GET to sign in from a viewer link", code: "method_not_allowed" });
        return;
      }
      const token = String(new URL(req.url || "/", "http://localhost").searchParams.get("token") || "").trim();
      const record = token ? viewerLogins.get(token) : null;
      if (!record || record.expiresAt <= Date.now()) {
        viewerLogins.delete(token);
        res.statusCode = 401;
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end("<!doctype html><meta charset=\"utf-8\"><title>登录链接已失效</title><p>登录链接已失效或已被使用，请在连接器中重新生成。</p>");
        return;
      }
      viewerLogins.delete(token);
      res.setHeader("set-cookie", sessionCookie(record.session, req));
      res.setHeader("cache-control", "no-store");
      const params = new URLSearchParams();
      if (record.file) {
        params.set("file", record.file);
      }
      if (record.dir) {
        params.set("dir", record.dir);
      }
      const query = params.toString();
      res.statusCode = 302;
      res.setHeader("location", `/${query ? `?${query}` : ""}`);
      res.end();
      return;
    }
    if (pathname === "/api/auth/me") {
      if (method !== "GET") {
        res.setHeader("allow", "GET");
        sendJson(res, 405, { error: "Use GET to read the current user", code: "method_not_allowed" });
        return;
      }
      withUser(req, res, (user) => sendJson(res, 200, { user }));
      return;
    }
    sendJson(res, 404, { error: "Not found", code: "not_found" });
  }

  async function handleMcpKeysRoute(req, res, pathname) {
    const method = String(req.method || "GET").toUpperCase();
    if (pathname === "/api/mcp/keys") {
      if (method === "GET") {
        withUser(req, res, (user) => sendJson(res, 200, { keys: store.listKeys(user.id) }));
        return;
      }
      if (method === "POST") {
        const body = await readJsonBody(req);
        withUser(req, res, (user) => sendJson(res, 201, store.createKey(user.id, body.name)));
        return;
      }
      res.setHeader("allow", "GET, POST");
      sendJson(res, 405, { error: "Unsupported method", code: "method_not_allowed" });
      return;
    }
    const match = pathname.match(/^\/api\/mcp\/keys\/([^/]+)(?:\/(rotate|disable|reveal))?$/u);
    if (!match) {
      sendJson(res, 404, { error: "Not found", code: "not_found" });
      return;
    }
    const keyId = decodeURIComponent(match[1]);
    const action = match[2] || "";
    if (action === "rotate") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to rotate a key", code: "method_not_allowed" });
        return;
      }
      withUser(req, res, (user) => sendJson(res, 200, store.rotateKey(user.id, keyId)));
      return;
    }
    if (action === "reveal") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to reveal a key", code: "method_not_allowed" });
        return;
      }
      withUser(req, res, (user) => sendJson(res, 200, store.revealKey(user.id, keyId)));
      return;
    }
    if (action === "disable") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to disable a key", code: "method_not_allowed" });
        return;
      }
      withUser(req, res, (user) => sendJson(res, 200, { record: store.disableKey(user.id, keyId) }));
      return;
    }
    if (method === "DELETE") {
      withUser(req, res, (user) => sendJson(res, 200, store.deleteKey(user.id, keyId)));
      return;
    }
    res.setHeader("allow", "DELETE");
    sendJson(res, 405, { error: "Unsupported method", code: "method_not_allowed" });
  }

  async function handleChatRoute(req, res, pathname) {
    if (pathname !== "/api/chat/messages") {
      sendJson(res, 404, { error: "Not found", code: "not_found" });
      return;
    }
    if (!chatStore) {
      sendJson(res, 503, { error: "Chat storage is unavailable", code: "chat_unavailable" });
      return;
    }
    const method = String(req.method || "GET").toUpperCase();
    if (method === "GET") {
      withUser(req, res, (user) => sendJson(res, 200, chatStore.read(user.id)));
      return;
    }
    if (method === "PUT") {
      const body = await readJsonBody(req, { limitBytes: 512 * 1024 });
      withUser(req, res, (user) => {
        try {
          sendJson(res, 200, chatStore.replace(user.id, body.messages));
        } catch (error) {
          sendJson(res, 400, { error: error.message, code: "invalid_chat_payload" });
        }
      });
      return;
    }
    if (method === "DELETE") {
      withUser(req, res, (user) => sendJson(res, 200, chatStore.clear(user.id)));
      return;
    }
    res.setHeader("allow", "GET, PUT, DELETE");
    sendJson(res, 405, { error: "Unsupported method", code: "method_not_allowed" });
  }

  async function handleDemoRoute(req, res, pathname) {
    if (!demoQueue) {
      sendJson(res, 503, { error: "Demo commands are unavailable", code: "demo_unavailable" });
      return;
    }
    const method = String(req.method || "GET").toUpperCase();
    if (pathname === "/api/demo/commands") {
      if (method !== "GET") {
        res.setHeader("allow", "GET");
        sendJson(res, 405, { error: "Use GET to poll demo commands", code: "method_not_allowed" });
        return;
      }
      withUser(req, res, (user) => {
        const commands = demoQueue.drain(user.id);
        sendJson(res, 200, { commands });
      });
      return;
    }
    if (pathname === "/api/demo/report") {
      if (method !== "POST") {
        res.setHeader("allow", "POST");
        sendJson(res, 405, { error: "Use POST to report demo results", code: "method_not_allowed" });
        return;
      }
      const body = await readJsonBody(req, { limitBytes: 8 * 1024 });
      withUser(req, res, (user) => {
        const record = demoQueue.report(user.id, {
          commandId: body?.commandId,
          ok: body?.ok === true,
          error: body?.error
        });
        sendJson(res, 200, { ok: true, report: record });
      });
      return;
    }
    sendJson(res, 404, { error: "Not found", code: "not_found" });
  }

  function handleMcpConfig(req, res) {
    withUser(req, res, () => {
      sendJson(res, 200, {
        endpoint: "/api/mcp",
        transport: "streamable-http",
        protocolVersion: mcpStatus.protocolVersion || "",
        server: { name: SERVER_NAME, version: SERVER_VERSION },
        auth: { header: "Authorization", scheme: "Bearer" },
        tools: MCP_TOOLS,
      });
    });
  }

  async function handleMcpRequestRoute(req, res) {
    const method = String(req.method || "GET").toUpperCase();
    if (method !== "POST") {
      res.setHeader("allow", "POST");
      sendJson(res, 405, { error: "MCP endpoint requires POST", code: "method_not_allowed" });
      return;
    }
    const authorization = String(req.headers.authorization || "").trim();
    const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
    const apiKey = bearer || String(req.headers["x-api-key"] || "").trim();
    const user = apiKey ? store.authenticateKey(apiKey) : null;
    if (!user) {
      sendJson(res, 401, { error: "Invalid or missing MCP API key", code: "unauthorized" });
      return;
    }
    const payload = await readJsonBody(req, { limitBytes: 32 * 1024 * 1024 });
    const messages = Array.isArray(payload) ? payload : [payload];
    const responses = [];
    for (const message of messages) {
      const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
      const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim();
      const localHost = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(String(req.headers.host || ""));
      const protocol = forwardedProto || (req.socket?.encrypted ? "https" : localHost ? "http" : "https");
      const host = forwardedHost || String(req.headers.host || "").trim();
      const origin = host ? `${protocol}://${host}` : "";
      const response = await handleMcpRequest(message, { runtime: mcpRuntime, user, origin });
      if (response) {
        responses.push(response);
      }
    }
    if (!responses.length) {
      res.statusCode = 202;
      res.end();
      return;
    }
    sendJson(res, 200, Array.isArray(payload) ? responses : responses[0]);
  }

  return async function authApiMiddleware(req, res, next) {
    const requestUrl = new URL(req.url || "/", "http://localhost");
    const pathname = requestUrl.pathname;
    if (pathname.startsWith("/api/")) {
      try {
        if (pathname === "/api/mcp") {
          await handleMcpRequestRoute(req, res);
          return;
        }
        if (pathname === "/api/mcp/config") {
          handleMcpConfig(req, res);
          return;
        }
        if (pathname.startsWith("/api/auth/")) {
          await handleAuthRoute(req, res, pathname);
          return;
        }
        if (pathname.startsWith("/api/mcp/keys")) {
          await handleMcpKeysRoute(req, res, pathname);
          return;
        }
        if (pathname.startsWith("/api/chat/")) {
          await handleChatRoute(req, res, pathname);
          return;
        }
        if (pathname.startsWith("/api/demo/")) {
          await handleDemoRoute(req, res, pathname);
          return;
        }
        sendJson(res, 404, { error: "Not found", code: "not_found" });
        return;
      } catch (error) {
        if (error instanceof AuthError) {
          sendJson(res, error.status, { error: error.message, code: error.code });
          return;
        }
        sendJson(res, 500, { error: "Internal server error", code: "internal_error" });
        return;
      }
    }
    if (pathname.startsWith("/__cad/")) {
      const user = currentUser(req);
      if (!user) {
        sendJson(res, 401, { error: "Authentication required", code: "unauthorized" });
        return;
      }
      req.cadUser = user;
    }
    next();
  };
}

export { SESSION_COOKIE };
