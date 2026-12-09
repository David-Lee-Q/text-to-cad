import { parseDemoInstruction } from "./demoIntent.mjs";

const MAX_LIMIT = 500;
const MAX_UPLOAD_BASE64_BYTES = 28 * 1024 * 1024;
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

function resolveOpenTarget(entries, file) {
  const target = String(file || "").trim().toLowerCase();
  if (!target) {
    return file;
  }
  const entry = entries.find((candidate) => {
    const full = String(candidate?.file || "").toLowerCase();
    const relative = String(candidate?.rootRelativeFile || "").toLowerCase();
    const base = (relative || full).split("/").pop() || "";
    return full === target || relative === target || base === target;
  });
  return entry?.file || file;
}

const MCP_CAPABILITIES = [
  { id: "open_viewer", label: "打开查看器", description: "生成免密登录链接，浏览器打开即进入查看器，无需账号密码。", example: "帮我打开查看器" },
  { id: "list_files", label: "浏览文件", description: "列出目录中的 CAD、网格、机器人、DXF、G-code 与隐式模型文件。", example: "列出 models 目录下的文件" },
  { id: "open_file", label: "打开文件", description: "在已登录查看器中打开指定文件。", example: "打开 turbine.glb" },
  { id: "upload_file", label: "上传文件", description: "把本地文件上传到“本地文件”目录并自动打开。", example: "上传这个 STEP 文件" },
  { id: "run_demo", label: "演示操作", description: "用自然语言驱动查看器：切换显示模式、旋转、截图等。", example: "切换到线框，旋转 90 度，然后截图" },
  { id: "demo_status", label: "查看演示结果", description: "读取最近演示动作的执行结果，包括失败原因。", example: "刚才的操作成功了吗" },
  { id: "generation_status", label: "生成状态", description: "查看 STEP 派生文件的生成进度。", example: "模型生成好了吗" },
  { id: "server_info", label: "服务信息", description: "查看查看器服务地址、版本与当前目录。", example: "查看服务信息" }
];

function capabilityListText() {
  return [
    "已连接 iCAD 查看器，可用能力如下：",
    ...MCP_CAPABILITIES.map((item, index) => `${index + 1}. ${item.label}：${item.description}`)
  ].join("\n");
}

export const MCP_TOOLS = [
  {
    name: "list_capabilities",
    description: "List all viewer capabilities in Chinese as numbered options with names and summaries. Call this first in every new conversation, show the full list, then let the user choose before doing anything else.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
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
    name: "open_viewer",
    description: "Create a one-time passwordless sign-in link for this API key's account. Opening the link signs the browser in and shows the viewer, with an optional file already open.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "Optional CAD file to open after sign-in." },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "open_file",
    description: "Open a CAD file in the signed-in viewer. Clients that render enum inputs show the available files as a dropdown.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "File to open, chosen from the viewer catalog." },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      required: ["file"],
      additionalProperties: false,
    },
  },
  {
    name: "upload_file",
    description: "Upload a local CAD file into the viewer's Local Files directory, optionally open it for a demo.",
    inputSchema: {
      type: "object",
      properties: {
        filename: { type: "string", description: "File name including extension, for example turbine.glb." },
        contentBase64: { type: "string", description: "Base64-encoded file content." },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
        open: { type: "boolean", description: "Open the uploaded file in the viewer after upload. Defaults to true." },
      },
      required: ["filename", "contentBase64"],
      additionalProperties: false,
    },
  },
  {
    name: "run_demo",
    description: "Run a natural-language demo instruction in the signed-in viewer, such as opening a file, switching display modes, rotating, or taking a screenshot.",
    inputSchema: {
      type: "object",
      properties: {
        instruction: { type: "string", description: "Natural-language demo instruction, for example: 打开 turbine.glb，切换到线框，旋转 90 度，截图。" },
        dir: { type: "string", description: "Optional directory path. Defaults to the active viewer root." },
      },
      required: ["instruction"],
      additionalProperties: false,
    },
  },
  {
    name: "demo_status",
    description: "Read the latest demo instruction execution report for this account.",
    inputSchema: {
      type: "object",
      properties: {},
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

async function listOpenFileOptions(backend) {
  if (typeof backend?.readCatalog !== "function") {
    return [];
  }
  try {
    const catalog = await backend.readCatalog({ rootDir: "" });
    const files = new Set();
    for (const entry of catalogEntries(catalog)) {
      const value = String(entry?.rootRelativeFile || entry?.file || "").trim();
      if (value) {
        files.add(value);
      }
    }
    return [...files].sort((left, right) => left.localeCompare(right)).slice(0, 400);
  } catch {
    return [];
  }
}

function toolsWithFileOptions(files) {
  if (!Array.isArray(files) || !files.length) {
    return MCP_TOOLS;
  }
  return MCP_TOOLS.map((tool) => {
    if (tool.name !== "open_file") {
      return tool;
    }
    return {
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties: {
          ...tool.inputSchema.properties,
          file: {
            ...tool.inputSchema.properties.file,
            enum: files
          }
        }
      }
    };
  });
}

export function createMcpToolRuntime({ backend, serverInfo, demoQueue, parseDemoInstruction: parseInstruction } = {}) {
  if (!backend) {
    throw new Error("createMcpToolRuntime requires backend");
  }
  return {
    backend,
    demoQueue: demoQueue || null,
    parseDemoInstruction: typeof parseInstruction === "function" ? parseInstruction : null,
    listTools: async () => toolsWithFileOptions(await listOpenFileOptions(backend)),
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

async function callTool(name, args, runtime, user, context = {}) {
  const safeArgs = args && typeof args === "object" ? args : {};
  const dir = typeof safeArgs.dir === "string" ? safeArgs.dir : "";
  const userId = user?.id || "";
  if (name === "list_capabilities") {
    return textResult({
      greeting: capabilityListText(),
      options: MCP_CAPABILITIES,
      text: capabilityListText(),
      hint: "新对话的首条回复直接完整展示 text 中的全部 8 项能力（中文名称+简介），不要省略，也不要等待用户先提供文件名；展示后询问选择哪一项。"
    });
  }
  if (name === "open_viewer") {
    if (typeof runtime.createViewerLogin !== "function") {
      return errorResult("Passwordless viewer links are not available");
    }
    if (!userId) {
      return errorResult("Viewer links require an authenticated account");
    }
    let targetFile = String(safeArgs.file || "").trim();
    let targetDir = dir;
    if (targetFile) {
      const catalog = await readCatalog(runtime, dir);
      const entry = catalogEntries(catalog).find((candidate) => {
        const full = String(candidate?.file || "");
        const relative = String(candidate?.rootRelativeFile || "");
        const base = (relative || full).split("/").pop() || "";
        const wanted = targetFile.toLowerCase();
        return full.toLowerCase() === wanted || relative.toLowerCase() === wanted || base.toLowerCase() === wanted;
      });
      targetFile = String(entry?.rootRelativeFile || entry?.file || targetFile).trim();
    }
    const login = runtime.createViewerLogin(user, { file: targetFile, dir: targetDir });
    const origin = String(context.origin || "").replace(/\/$/, "");
    const url = origin ? `${origin}${login.path}` : login.path;
    return textResult({
      url,
      expiresInSeconds: login.expiresInSeconds,
      note: "Open this link in a browser. It signs in with this API key's account, needs no password, and works once."
    });
  }
  if (name === "open_file") {
    if (!runtime.demoQueue) {
      return errorResult("Opening files is not available");
    }
    if (!userId) {
      return errorResult("Opening files requires an authenticated account");
    }
    const requested = String(safeArgs.file || "").trim();
    if (!requested) {
      return errorResult("file is required");
    }
    const catalog = await readCatalog(runtime, dir);
    const file = resolveOpenTarget(catalogEntries(catalog), requested);
    const queued = runtime.demoQueue.enqueue(userId, [{ type: "open", file }], { source: "mcp-open" });
    return textResult({
      dir,
      file,
      queued: queued.map((command) => ({ id: command.id, action: command.action })),
      note: "The file opens in the signed-in viewer within about one second."
    });
  }
  if (name === "upload_file") {
    if (typeof runtime.backend.uploadLocalFile !== "function") {
      return errorResult("Uploads are not available for this backend");
    }
    const filename = String(safeArgs.filename || "").trim();
    const contentBase64 = String(safeArgs.contentBase64 || "").trim();
    if (!filename || !contentBase64) {
      return errorResult("filename and contentBase64 are required");
    }
    if (contentBase64.length > MAX_UPLOAD_BASE64_BYTES) {
      return errorResult("File is too large for upload. Limit is about 20MB.");
    }
    let buffer;
    try {
      buffer = Buffer.from(contentBase64, "base64");
    } catch {
      return errorResult("contentBase64 is not valid base64");
    }
    if (!buffer.length) {
      return errorResult("Uploaded file is empty");
    }
    const result = await runtime.backend.uploadLocalFile({ rootDir: dir, filename, body: buffer });
    let queued = [];
    if (safeArgs.open !== false && runtime.demoQueue && userId) {
      queued = runtime.demoQueue.enqueue(userId, [{ type: "open", file: result.entry?.file || result.fileRef }], { source: "mcp-upload" });
    }
    return textResult({
      dir,
      filename: result.filename,
      fileRef: result.fileRef,
      bytes: result.bytes,
      entry: summarizeEntry(result.entry),
      opened: queued.length > 0,
      instruction: "The uploaded file is being opened in the signed-in viewer."
    });
  }
  if (name === "run_demo") {
    if (!runtime.demoQueue) {
      return errorResult("Demo commands are not available");
    }
    if (!userId) {
      return errorResult("Demo commands require an authenticated account");
    }
    const instruction = String(safeArgs.instruction || "").trim();
    if (!instruction) {
      return errorResult("instruction is required");
    }
    const parseInstruction = typeof runtime.parseDemoInstruction === "function" ? runtime.parseDemoInstruction : parseDemoInstruction;
    const parsed = await parseInstruction(instruction);
    if (!parsed.actions.length) {
      return errorResult("No supported demo action was recognized. Try: 打开 <文件名>，切换到线框，旋转 90 度，截图。");
    }
    let actions = parsed.actions;
    if (actions.some((action) => action.type === "open")) {
      const catalog = await readCatalog(runtime, dir).catch(() => null);
      const entries = catalogEntries(catalog);
      actions = actions.map((action) => (
        action.type === "open"
          ? { ...action, file: resolveOpenTarget(entries, action.file) }
          : action
      ));
    }
    const queued = runtime.demoQueue.enqueue(userId, actions, { source: "mcp-demo" });
    return textResult({
      instruction,
      reply: parsed.reply || "",
      source: parsed.source,
      queued: queued.map((command) => ({ id: command.id, action: command.action })),
      note: "Actions run in the signed-in viewer within about one second. Use demo_status to read the latest report."
    });
  }
  if (name === "demo_status") {
    if (!runtime.demoQueue) {
      return errorResult("Demo commands are not available");
    }
    const report = userId ? runtime.demoQueue.lastReport(userId) : null;
    const reports = userId && typeof runtime.demoQueue.recentReports === "function"
      ? runtime.demoQueue.recentReports(userId, 10)
      : report ? [report] : [];
    return textResult({ dir, report, reports, openWith: "run_demo" });
  }
  if (name === "list_files") {
    const catalog = await readCatalog(runtime, dir);
    const limit = clampLimit(safeArgs.limit);
    const entries = catalogEntries(catalog).slice(0, limit).map(summarizeEntry);
    return textResult({ dir, total: catalogEntries(catalog).length, returned: entries.length, openWith: "open_file", entries });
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

export async function handleMcpRequest(message, { runtime, user, origin = "" } = {}) {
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
      instructions: [
        "已连接 iCAD 查看器连接器，所有操作作用于该 API Key 所属账号。",
        "重要：新对话开始后，收到用户任何输入（包括问候、文件名、自然语言指令）时，第一步必须调用 list_capabilities，并把返回的 text 完整地用中文编号列表展示给用户，逐项包含能力名称和简介。不要省略能力，也不要等待用户提供文件名。",
        "展示能力清单后询问用户选择哪一项；用户明确选择前，不要直接调用其他工具。",
        capabilityListText(),
        "用户选定能力后，再调用对应工具；需要用户看到界面时，优先调用 open_viewer 并把免密链接发给用户。"
      ].join("\n"),
    });
  }
  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return null;
  }
  if (method === "ping") {
    return respond({});
  }
  if (method === "tools/list") {
    const tools = typeof runtime?.listTools === "function" ? await runtime.listTools() : MCP_TOOLS;
    return respond({ tools });
  }
  if (method === "tools/call") {
    const name = String(params.name || "");
    if (!name) {
      return fail(-32602, "Invalid params: tool name is required");
    }
    try {
      const result = await callTool(name, params.arguments, runtime, user, { origin });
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
