const DISPLAY_MODES = [
  ["solid", ["实体", "solid"]],
  ["rendered", ["渲染", "rendered"]],
  ["transparent", ["x射线", "透视x", "transparent", "xray", "x-ray"]],
  ["hidden_edges", ["隐藏线", "hidden edges", "hidden_edges"]],
  ["hidden_lines_removed", ["线条", "hidden lines removed"]],
  ["unshaded", ["平面", "unshaded"]],
  ["wireframe", ["线框", "wireframe"]]
];

const PROJECTIONS = [
  ["orthographic", ["正射", "正交", "orthographic"]],
  ["perspective", ["透视", "perspective"]]
];

function normalize(text) {
  return String(text || "").trim().toLowerCase();
}

function matchOption(options, value) {
  const target = normalize(value);
  for (const [canonical, aliases] of options) {
    if (aliases.some((alias) => target === alias || target.includes(alias))) {
      return canonical;
    }
  }
  return null;
}

function splitSegments(text) {
  return String(text || "")
    .split(/[，,、;；\n]|(?:\s*然后\s*)|(?:\s*接着\s*)|(?:\s*再\s*)|(?:\s*并\s*)|(?:\s*and then\s*)/i)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

export function parseDemoInstructionLocally(text) {
  const actions = [];
  const add = (action) => {
    if (action) {
      actions.push(action);
    }
  };
  for (const segment of splitSegments(text)) {
    const lower = normalize(segment);
    let match = segment.match(/^(?:打开|展示|显示文件|open|show)\s+(.+)$/i);
    if (match && !/^(实体|渲染|线框|平面|透视|正射|x射线|隐藏线|线条)$/.test(normalize(match[1]))) {
      add({ type: "open", file: match[1].trim() });
      continue;
    }
    match = segment.match(/(?:切换(?:到|为)?|设置显示模式|显示模式|display(?:\s+mode)?|set\s+display(?:\s+mode)?)\s*[:：]?\s*(.+)$/i);
    if (match) {
      const mode = matchOption(DISPLAY_MODES, match[1]);
      if (mode) {
        add({ type: "display", mode });
        continue;
      }
    }
    const modeOnly = matchOption(DISPLAY_MODES, lower.replace(/^(?:切换到|切换为|显示|使用)\s*/u, ""));
    if (modeOnly && /实体|渲染|线框|平面|隐藏线|线条|x射线|solid|wireframe|rendered|unshaded|hidden|transparent/i.test(segment)) {
      add({ type: "display", mode: modeOnly });
      continue;
    }
    if (/正射|正交|orthographic/i.test(segment)) {
      add({ type: "projection", projection: "orthographic" });
      continue;
    }
    if (/透视投影|投影.*透视|perspective/i.test(segment)) {
      add({ type: "projection", projection: "perspective" });
      continue;
    }
    if (matchOption(PROJECTIONS, lower) === "perspective" && /投影/.test(segment)) {
      add({ type: "projection", projection: "perspective" });
      continue;
    }
    match = segment.match(/(?:旋转|转动|rotate)\s*(-?\d+(?:\.\d+)?)\s*(?:度|°|deg)?/i);
    if (match) {
      const angle = Number(match[1]);
      if (Number.isFinite(angle)) {
        add({ type: "rotate", angle });
        continue;
      }
    }
    if (/截图|截屏|screenshot|screen shot/i.test(segment)) {
      add({ type: "screenshot" });
      continue;
    }
    if (/适配|适合窗口|fit(?:\s+view)?/i.test(segment)) {
      add({ type: "fit" });
      continue;
    }
    if (/重置视图|重设视图|reset(?:\s+view)?/i.test(segment)) {
      add({ type: "reset" });
      continue;
    }
    if (/(?:退出|关闭)预览|exit preview/i.test(segment)) {
      add({ type: "preview", enabled: false });
      continue;
    }
    if (/预览|preview/i.test(segment)) {
      add({ type: "preview", enabled: true });
      continue;
    }
    if (/深色|暗色|dark/i.test(segment)) {
      add({ type: "theme", value: "dark" });
      continue;
    }
    if (/浅色|亮色|light/i.test(segment)) {
      add({ type: "theme", value: "light" });
    }
  }
  return actions;
}

function validateActions(value) {
  const raw = Array.isArray(value) ? value : [];
  const actions = [];
  for (const item of raw) {
    const type = String(item?.type || "").trim();
    if (type === "open" && item?.file) {
      actions.push({ type: "open", file: String(item.file).trim() });
    } else if (type === "display") {
      const mode = DISPLAY_MODES.find(([name]) => name === String(item?.mode || ""));
      if (mode) {
        actions.push({ type: "display", mode: mode[0] });
      }
    } else if (type === "projection" && ["orthographic", "perspective"].includes(item?.projection)) {
      actions.push({ type: "projection", projection: item.projection });
    } else if (type === "rotate" && Number.isFinite(Number(item?.angle))) {
      actions.push({ type: "rotate", angle: Number(item.angle) });
    } else if (["fit", "reset", "screenshot"].includes(type)) {
      actions.push({ type });
    } else if (type === "preview") {
      actions.push({ type: "preview", enabled: item?.enabled !== false });
    } else if (type === "theme" && ["light", "dark"].includes(item?.value)) {
      actions.push({ type: "theme", value: item.value });
    }
  }
  return actions;
}

function extractJson(content) {
  const text = String(content || "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const SYSTEM_PROMPT = [
  "You translate a demo instruction for a 3D CAD viewer into an ordered JSON action list.",
  "Reply with JSON only: {\"reply\":\"short confirmation in the user's language\",\"actions\":[...]}.",
  "Allowed actions:",
  "{\"type\":\"open\",\"file\":\"<file name or path>\"}",
  "{\"type\":\"display\",\"mode\":\"solid|rendered|transparent|hidden_edges|hidden_lines_removed|unshaded|wireframe\"}",
  "{\"type\":\"projection\",\"projection\":\"orthographic|perspective\"}",
  "{\"type\":\"rotate\",\"angle\":<degrees>}",
  "{\"type\":\"fit\"}",
  "{\"type\":\"reset\"}",
  "{\"type\":\"screenshot\"}",
  "{\"type\":\"preview\",\"enabled\":true|false}",
  "{\"type\":\"theme\",\"value\":\"light|dark\"}",
  "Keep the original order. Omit actions you cannot map."
].join("\n");

export async function parseDemoInstruction(text, {
  apiKey = process.env.OPENAI_API_KEY,
  baseUrl = process.env.OPENAI_BASE_URL || "https://gpt.cosmoplat.com/v1",
  model = process.env.OPENAI_MODEL || "cosmo-mind-nothink",
  timeoutMs = 20000
} = {}) {
  const instruction = String(text || "").trim();
  if (!instruction) {
    return { actions: [], reply: "", source: "local" };
  }
  if (apiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetch(`${baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              { role: "user", content: instruction }
            ]
          }),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timer);
      }
      if (response.ok) {
        const payload = await response.json();
        const message = payload?.choices?.[0]?.message || {};
        const parsed = extractJson(message.content || message.reasoning_content || "");
        const actions = validateActions(parsed?.actions);
        if (actions.length) {
          return {
            actions,
            reply: String(parsed?.reply || "").trim(),
            source: "llm"
          };
        }
      }
    } catch {
      // fall back to the local parser
    }
  }
  return { actions: parseDemoInstructionLocally(instruction), reply: "", source: "local" };
}
