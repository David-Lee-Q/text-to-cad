const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_PER_USER = 40;

function prune(entry, now, ttlMs) {
  if (!entry) {
    return entry;
  }
  entry.commands = entry.commands.filter((command) => now - command.createdAt <= ttlMs);
  return entry;
}

export function createDemoQueue({ ttlMs = DEFAULT_TTL_MS, maxPerUser = DEFAULT_MAX_PER_USER } = {}) {
  const queues = new Map();
  const reports = new Map();
  const RECENT_REPORT_LIMIT = 20;
  let sequence = 0;

  function entryFor(userId) {
    const key = String(userId || "");
    const now = Date.now();
    const current = prune(queues.get(key), now, ttlMs) || { commands: [] };
    queues.set(key, current);
    return { key, entry: current };
  }

  function enqueue(userId, actions = [], { source = "mcp" } = {}) {
    const { key, entry } = entryFor(userId);
    const commands = actions.map((action) => ({
      id: `demo-${Date.now()}-${++sequence}`,
      action,
      source,
      createdAt: Date.now()
    }));
    entry.commands.push(...commands);
    if (entry.commands.length > maxPerUser) {
      entry.commands = entry.commands.slice(-maxPerUser);
    }
    return commands;
  }

  function drain(userId) {
    const { key, entry } = entryFor(userId);
    const commands = entry.commands;
    entry.commands = [];
    queues.set(key, entry);
    return commands;
  }

  function report(userId, { commandId = "", ok = false, error = "" } = {}) {
    const key = String(userId || "");
    const record = {
      commandId: String(commandId || ""),
      ok: ok === true,
      error: String(error || "").slice(0, 300),
      at: new Date().toISOString()
    };
    const history = reports.get(key) || [];
    history.push(record);
    reports.set(key, history.slice(-RECENT_REPORT_LIMIT));
    return record;
  }

  function lastReport(userId) {
    const history = reports.get(String(userId || "")) || [];
    return history[history.length - 1] || null;
  }

  function recentReports(userId, limit = 10) {
    const history = reports.get(String(userId || "")) || [];
    return history.slice(-Math.max(1, limit));
  }

  function clear(userId) {
    const key = String(userId || "");
    queues.delete(key);
    reports.delete(key);
  }

  return { enqueue, drain, report, lastReport, recentReports, clear };
}
