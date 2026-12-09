const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 100;
const PROTOCOL_VERSION = "2024-11-05";
const SERVER_NAME = "icad-viewer";
const SERVER_VERSION = "1.0.0";

const SUMMARY_FIELDS = [
  "file",
  "name",
  "title",
  "kind",
  "format",
  "sourceFormat",
  "extension",
  "path",
  "size",
  "bytes",
  "isDirectory",
  "hasMesh",
  "hasDxf",
  "hasGcode",
  "hasUrdf",
  "hasStep",
  "hasImplicit",
];

function clampLimit(value, fallback = DEFAULT_LIMIT) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(parsed, MAX_LIMIT);
}

function summarizeEntry(entry) {
  if (!entry || typeof entry !== "object") {
    return entry;
  }
  const summary = {};
  for (const field of SUMMARY_FIELDS) {
    if (entry[field] !== undefined && entry[field] !== null && entry[field] !== "") {
      summary[field] = entry[field];
    }
  }
  if (!Object.keys(summary).length) {
    return entry;
  }
  return summary;
}

function catalogEntries(catalog) {
  return Array.isArray(catalog?.entries) ? catalog.entries : [];
}

export const MCP_TOOLS = [
  {
    name: "list_files",
    description: "List CAD, mesh, robot, DXF, G-code and implicit files in a viewer directory.",
    inputSchema: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
        limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: "Maximum entries to return." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_files",
    description: "Search the viewer catalog by file name, path or kind.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Case-insensitive search text." },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
        limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: "Maximum matches to return." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "file_info",
    description: "Return metadata for a single file in the viewer catalog.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "File path or file name to inspect." },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      required: ["file"],
      additionalProperties: false,
    },
  },
  {
    name: "generation_status",
    description: "Read the STEP artifact generation status for a directory.",
    inputSchema: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "server_info",
    description: "Return iCAD viewer server information, including roots and capabilities.",
    inputSchema: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      additionalProperties: false,
    },
  },
];

export function createMcpToolRuntime({ backend, serverInfo } = {}) {
  if (!backend) {
    throw new Error("createMcpToolRuntime requires backend");
  }
  return {
    backend,
    serverInfo: typeof serverInfo === "function" ? serverInfo : () => ({}),
  };
}

async function readCatalog(runtime, dir = "") {
  return runtime.backend.readCatalog({ rootDir: String(dir || "") });
}

function textResult(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(message) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

async function callTool(name, args, runtime) {
  const safeArgs = args && typeof args === "object" ? args : {};
  const dir = typeof safeArgs.dir === "string" ? safeArgs.dir : "";
  if (name === "list_files") {
    const catalog = await readCatalog(runtime, dir);
    const limit = clampLimit(safeArgs.limit);
    const entries = catalogEntries(catalog).slice(0, limit).map(summarizeEntry);
    return textResult({ dir, total: catalogEntries(catalog).length, returned: entries.length, entries });
  }
  if (name === "search_files") {
    const query = String(safeArgs.query || "").trim().toLowerCase();
    if (!query) {
      return errorResult("query is required");
    }
    const limit = clampLimit(safeArgs.limit, 30);
    const catalog = await readCatalog(runtime, dir);
    const matches = catalogEntries(catalog)
      .filter((entry) => JSON.stringify(summarizeEntry(entry)).toLowerCase().includes(query))
      .slice(0, limit)
      .map(summarizeEntry);
    return textResult({ dir, query, returned: matches.length, matches });
  }
  if (name === "file_info") {
    const file = String(safeArgs.file || "").trim();
    if (!file) {
      return errorResult("file is required");
    }
    const catalog = await readCatalog(runtime, dir);
    const target = file.toLowerCase();
    const entry = catalogEntries(catalog).find((candidate) => {
      const ref = String(candidate?.file || "").toLowerCase();
      const base = ref.split("/").pop() || "";
      return ref === target || base === target || ref.endsWith(`/${target}`);
    });
    if (!entry) {
      return errorResult(`File not found: ${file}`);
    }
    return textResult({ dir, entry: summarizeEntry(entry) });
  }
  if (name === "generation_status") {
    if (typeof runtime.backend.readGenerationStatus !== "function") {
      return errorResult("Generation status is not available for this backend");
    }
    const status = await runtime.backend.readGenerationStatus({ rootDir: dir });
    return textResult({ dir, status });
  }
  if (name === "server_info") {
    return textResult(runtime.serverInfo({ rootDir: dir }));
  }
  return null;
}

export async function handleMcpRequest(message, { runtime, user } = {}) {
  const id = message && Object.prototype.hasOwnProperty.call(message, "id") ? message.id : undefined;
  const isNotification = id === undefined;

  function respond(result) {
    return isNotification ? null : { jsonrpc: "2.0", id, result };
  }

  function fail(code, errorMessage, data) {
    if (isNotification) {
      return null;
    }
    const error = { code, message: errorMessage };
    if (data !== undefined) {
      error.data = data;
    }
    return { jsonrpc: "2.0", id, error };
  }

  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
    return fail(-32600, "Invalid Request");
  }
  const method = String(message.method || "");
  const params = message.params && typeof message.params === "object" ? message.params : {};

  if (method === "initialize") {
    return respond({
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: {
        name: SERVER_NAME,
        version: SERVER_VERSION,
        title: "iCAD viewer MCP",
        user: user ? { id: user.id, name: user.name } : null,
      },
      instructions: "Use these tools to browse and inspect files available to this iCAD viewer.",
    });
  }
  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return null;
  }
  if (method === "ping") {
    return respond({});
  }
  if (method === "tools/list") {
    return respond({ tools: MCP_TOOLS });
  }
  if (method === "tools/call") {
    const name = String(params.name || "");
    if (!name) {
      return fail(-32602, "Invalid params: tool name is required");
    }
    try {
      const result = await callTool(name, params.arguments, runtime);
      if (!result) {
        return fail(-32602, `Unknown tool: ${name}`);
      }
      return respond(result);
    } catch (error) {
      return respond(errorResult(error instanceof Error ? error.message : String(error)));
    }
  }
  return fail(-32601, `Method not found: ${method}`);
}

export { PROTOCOL_VERSION, SERVER_NAME, SERVER_VERSION, summarizeEntry };
