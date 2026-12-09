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
});

test("tools/list exposes the catalog tools", async () => {
  const response = await handleMcpRequest(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { runtime: fixtureRuntime(), user },
  );
  const names = response.result.tools.map((tool) => tool.name);
  assert.deepEqual(names, MCP_TOOLS.map((tool) => tool.name));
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
