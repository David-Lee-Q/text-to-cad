const COMMAND_POLL_INTERVAL_MS = 1200;
const ACTION_GAP_MS = 550;
const OPEN_RETRY_COUNT = 40;
const OPEN_RETRY_DELAY_MS = 500;

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function fileAppearsInUrl(file) {
  const value = String(file || "").trim();
  if (!value) {
    return false;
  }
  const base = value.split("/").pop() || value;
  const search = decodeURIComponent(window.location.search);
  return search.includes(value) || search.includes(base);
}

async function executeAction(action, getActions) {
  const type = String(action?.type || "");
  if (type === "open") {
    const file = String(action?.file || "").trim();
    if (!file) {
      throw new Error("Missing file to open");
    }
    for (let attempt = 0; attempt < OPEN_RETRY_COUNT; attempt += 1) {
      getActions()?.openFile?.(file);
      if (fileAppearsInUrl(file)) {
        return;
      }
      await delay(OPEN_RETRY_DELAY_MS);
    }
    throw new Error(`Could not open file: ${file}`);
  }
  const actions = getActions();
  if (type === "display") {
    actions?.setDisplayMode?.(action.mode);
    return;
  }
  if (type === "projection") {
    actions?.setProjection?.(action.projection);
    return;
  }
  if (type === "rotate") {
    actions?.rotateModel?.(Number(action.angle));
    return;
  }
  if (type === "fit") {
    actions?.fitView?.();
    return;
  }
  if (type === "reset") {
    actions?.resetView?.();
    return;
  }
  if (type === "screenshot") {
    actions?.screenshot?.();
    return;
  }
  if (type === "preview") {
    if (action.enabled === false) {
      actions?.exitPreview?.();
    } else {
      actions?.enterPreview?.();
    }
    return;
  }
  if (type === "theme") {
    actions?.setTheme?.(action.value === "light" ? "light" : "dark");
    return;
  }
  throw new Error(`Unsupported demo action: ${type}`);
}

async function postReport(commandId, ok, error) {
  try {
    await fetch("/api/demo/report", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId, ok, error: error || "" })
    });
  } catch {
    // Reporting is best-effort.
  }
}

export function startDemoCommandPolling({ actions, getActions, onStatus } = {}) {
  const readActions = typeof getActions === "function" ? getActions : () => actions;
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return () => {};
  }
  let stopped = false;
  let timer = null;
  let busy = false;

  async function poll() {
    if (stopped || busy) {
      return;
    }
    busy = true;
    try {
      const response = await fetch("/api/demo/commands", {
        credentials: "same-origin",
        headers: { accept: "application/json" }
      });
      if (response.ok) {
        const payload = await response.json();
        const commands = Array.isArray(payload?.commands) ? payload.commands : [];
        for (const command of commands) {
          let ok = true;
          let error = "";
          try {
            await executeAction(command?.action, readActions);
          } catch (actionError) {
            ok = false;
            error = actionError instanceof Error ? actionError.message : String(actionError);
          }
          await postReport(command?.id, ok, error);
          onStatus?.({ command, ok, error });
          await delay(ACTION_GAP_MS);
        }
      }
    } catch {
      // Ignore polling errors and retry on the next tick.
    } finally {
      busy = false;
      schedule();
    }
  }

  function schedule() {
    if (stopped) {
      return;
    }
    timer = window.setTimeout(poll, COMMAND_POLL_INTERVAL_MS);
  }

  schedule();
  return () => {
    stopped = true;
    if (timer) {
      window.clearTimeout(timer);
    }
  };
}
