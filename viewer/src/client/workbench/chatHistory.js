const CHAT_ENDPOINT = "/api/chat/messages";

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchChatHistory() {
  const response = await fetch(CHAT_ENDPOINT, {
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Failed to load chat history: ${response.status}`);
  }
  const payload = await readJson(response);
  return Array.isArray(payload?.messages) ? payload.messages : [];
}

export async function saveChatHistory(messages) {
  const response = await fetch(CHAT_ENDPOINT, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!response.ok) {
    throw new Error(`Failed to save chat history: ${response.status}`);
  }
  const payload = await readJson(response);
  return Array.isArray(payload?.messages) ? payload.messages : messages;
}

export function persistableChatMessages(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message && message.id !== "greeting" && message.kind !== "pending")
    .map((message) => ({
      id: String(message.id || ""),
      role: message.role === "assistant" ? "assistant" : "user",
      kind: message.kind === "ok" || message.kind === "error" ? message.kind : "text",
      text: String(message.text || ""),
    }))
    .filter((message) => message.text.trim());
}
