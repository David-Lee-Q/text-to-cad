import assert from "node:assert/strict";
import test from "node:test";

import { MCP_TOOLS, createMcpToolRuntime, handleMcpRequest } from "./mcpTools.mjs";

function fixtureRuntime() {
  const backend = {
    readCatalog({ rootDir = "" } = {}) {
      return {
        entries: [
          { file: "/models/gear.step", name: "gear.step", kind: "step", hasMesh: true },
          { file: "/models/robot.urdf", name: "robot.urdf", kind: "urdf", hasUrdf: true },
          { file: "/models/part.dxf", name: "part.dxf", kind: "dxf", hasDxf: true },
        ],
        rootDir,
      };
    },
    readGenerationStatus() {
      return { active: false };
    },
  };
  return createMcpToolRuntime({
    backend,
    serverInfo: ({ rootDir }) => ({ port: 4178, rootDir }),
  });
}

const user = { id: "u1", name: "Ada" };

async function call(runtime, name, args) {
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    { runtime, user },
  );
  return JSON.parse(response.result.content[0].text);
}

test("initialize advertises tools capability", async () => {
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { runtime: fixtureRuntime(), user },
  );
  assert.equal(response.result.protocolVersion, "2024-11-05");
  assert.equal(response.result.capabilities.tools.listChanged, false);
  assert.equal(response.result.serverInfo.name, "icad-viewer");
  assert.match(response.result.instructions, /list_capabilities/u);
  assert.match(response.result.instructions, /任何输入/u);
  for (const capability of ["打开查看器", "浏览文件", "打开文件", "上传文件", "演示操作", "查看演示结果", "生成状态", "服务信息"]) {
    assert.match(response.result.instructions, new RegExp(capability, "u"));
  }
});

test("list_capabilities returns Chinese numbered options", async () => {
  const result = await call(fixtureRuntime(), "list_capabilities", {});
  assert.match(result.greeting, /iCAD/u);
  assert.ok(result.options.length >= 8);
  assert.equal(result.options[0].id, "open_viewer");
  assert.match(result.options[0].label, /[\u4e00-\u9fff]/u);
  assert.match(result.hint, /用户/u);
  assert.equal(result.options.length, 8);
  assert.equal(result.text, result.greeting);
  const lines = result.text.split("\n");
  assert.equal(lines.length, 9);
  for (const [index, option] of result.options.entries()) {
    assert.match(lines[index + 1], new RegExp(`^${index + 1}\\. ${option.label}：`, "u"));
    assert.ok(lines[index + 1].includes(option.description));
  }
});

test("tools/list exposes the catalog tools", async () => {
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { runtime: fixtureRuntime(), user },
  );
  const names = response.result.tools.map((tool) => tool.name);
  assert.deepEqual(names, MCP_TOOLS.map((tool) => tool.name));
  const openFile = response.result.tools.find((tool) => tool.name === "open_file");
  assert.deepEqual(openFile.inputSchema.properties.file.enum, [
    "/models/gear.step",
    "/models/part.dxf",
    "/models/robot.urdf"
  ]);
});

test("open_file resolves a dropdown value and queues an open action", async () => {
  const { createDemoQueue } = await import("./demoQueue.mjs");
  const demoQueue = createDemoQueue();
  const runtime = createMcpToolRuntime({
    backend: fixtureRuntime().backend,
    demoQueue
  });
  const result = await call(runtime, "open_file", { file: "/models/gear.step" });
  assert.equal(result.file, "/models/gear.step");
  assert.equal(result.queued[0].action.type, "open");
  const queued = demoQueue.drain("u1");
  assert.deepEqual(queued[0].action, { type: "open", file: "/models/gear.step" });
});

test("list_files, search_files and file_info read the backend catalog", async () => {
  const runtime = fixtureRuntime();
  const listed = await call(runtime, "list_files", { dir: "/models" });
  assert.equal(listed.total, 3);
  assert.equal(listed.entries[0].name, "gear.step");

  const searched = await call(runtime, "search_files", { query: "robot" });
  assert.equal(searched.matches.length, 1);
  assert.equal(searched.matches[0].kind, "urdf");

  const info = await call(runtime, "file_info", { file: "part.dxf" });
  assert.equal(info.entry.kind, "dxf");

  const status = await call(runtime, "generation_status", {});
  assert.equal(status.status.active, false);

  const server = await call(runtime, "server_info", { dir: "/models" });
  assert.equal(server.rootDir, "/models");
});

test("unknown tools and missing arguments return JSON-RPC errors", async () => {
  const runtime = fixtureRuntime();
  const unknown = await handleMcpRequest(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "nope" } },
    { runtime, user },
  );
  assert.equal(unknown.error.code, -32602);

  const missing = await handleMcpRequest(
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_files", arguments: {} } },
    { runtime, user },
  );
  assert.equal(missing.result.isError, true);
});

test("notifications produce no response", async () => {
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { runtime: fixtureRuntime(), user },
  );
  assert.equal(response, null);
});

test("upload_file stores base64 content and queues an open action", async () => {
  const { createDemoQueue } = await import("./demoQueue.mjs");
  const demoQueue = createDemoQueue();
  const uploads = [];
  const runtime = createMcpToolRuntime({
    backend: {
      readCatalog: () => ({ entries: [] }),
      uploadLocalFile({ filename, body }) {
        uploads.push({ filename, size: body.length });
        return {
          filename,
          fileRef: `本地文件/${filename}`,
          bytes: body.length,
          entry: { file: `本地文件/${filename}`, name: filename, kind: "glb" }
        };
      }
    },
    demoQueue
  });
  const result = await call(runtime, "upload_file", {
    filename: "demo.glb",
    contentBase64: Buffer.from("glTF").toString("base64")
  });
  assert.equal(uploads[0].filename, "demo.glb");
  assert.equal(uploads[0].size, 4);
  assert.equal(result.fileRef, "本地文件/demo.glb");
  assert.equal(result.opened, true);
  const queued = demoQueue.drain("u1");
  assert.deepEqual(queued[0].action, { type: "open", file: "本地文件/demo.glb" });
});

test("run_demo parses natural language and queues ordered actions", async () => {
  const { createDemoQueue } = await import("./demoQueue.mjs");
  const demoQueue = createDemoQueue();
  const runtime = createMcpToolRuntime({
    backend: { readCatalog: () => ({ entries: [] }) },
    demoQueue,
    parseDemoInstruction: (text) => ({
      actions: text.includes("截图") ? [{ type: "fit" }, { type: "screenshot" }] : [],
      reply: "",
      source: "local"
    })
  });
  const result = await call(runtime, "run_demo", { instruction: "适配视图然后截图" });
  assert.equal(result.queued.length, 2);
  assert.deepEqual(result.queued.map((item) => item.action.type), ["fit", "screenshot"]);
  assert.equal(demoQueue.drain("u1").length, 2);
});

test("open_viewer returns an absolute passwordless link", async () => {
  const runtime = createMcpToolRuntime({
    backend: fixtureRuntime().backend,
    serverInfo: () => ({})
  });
  const seen = [];
  runtime.createViewerLogin = (userRecord, options) => {
    seen.push({ userId: userRecord.id, ...options });
    return { path: "/api/auth/mcp-login?token=t", expiresInSeconds: 120 };
  };
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "open_viewer", arguments: { file: "gear.step" } } },
    { runtime, user, origin: "https://example.test" },
  );
  const result = JSON.parse(response.result.content[0].text);
  assert.equal(result.url, "https://example.test/api/auth/mcp-login?token=t");
  assert.equal(result.expiresInSeconds, 120);
  assert.equal(seen[0].userId, "u1");
  assert.equal(seen[0].file, "/models/gear.step");
});

test("demo_status returns the latest execution report", async () => {
  const { createDemoQueue } = await import("./demoQueue.mjs");
  const demoQueue = createDemoQueue();
  demoQueue.report("u1", { commandId: "demo-1", ok: false, error: "boom" });
  const runtime = createMcpToolRuntime({ backend: { readCatalog: () => ({ entries: [] }) }, demoQueue });
  const result = await call(runtime, "demo_status", {});
  assert.equal(result.report.commandId, "demo-1");
  assert.equal(result.report.ok, false);
  assert.equal(result.reports.length, 1);
});
