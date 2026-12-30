// Client-side API helper storing auth token strictly in JS memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  sessionToken = token;
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export function setOnUnauthorized(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;

  constructor(status: number, code: string, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (sessionToken) {
    headers.set("Authorization", `Bearer ${sessionToken}`);
  }
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (res.status === 401 && path !== "/api/auth/login" && path !== "/api/auth/patient/verify-otp") {
    if (sessionToken && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const payload = isJson ? await res.json() : {};

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(payload?.error || "REQUEST_FAILED"),
      String(payload?.message || `Request failed (${res.status})`),
      payload
    );
  }

  return payload as T;
}

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (sessionToken) {
    headers.set("Authorization", `Bearer ${sessionToken}`);
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    let msg = "Download failed";
    try {
      const data = await res.json();
      msg = data.message || msg;
    } catch {
      // ignore non-json error
    }
    throw new ApiError(res.status, "DOWNLOAD_FAILED", msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function streamAiChat(
  messages: Array<{ role: "user" | "assistant"; text: string }>,
  onDelta: (chunk: string) => void
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  const res = await fetch("/api/ai/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({ messages }),
  });

  if (!res.ok || !res.body) {
    let msg = "Could not connect to AI assistant.";
    try {
      const data = await res.json();
      msg = data.message || msg;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, "AI_CHAT_ERROR", msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith("data:")) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      try {
        const evt = JSON.parse(jsonStr) as { type: string; text?: string; message?: string };
        if (evt.type === "delta" && evt.text) {
          onDelta(evt.text);
        } else if (evt.type === "error") {
          throw new Error(evt.message || "AI stream error");
        }
      } catch (err) {
        if (err instanceof Error && err.message !== "Unexpected end of JSON input") {
          throw err;
        }
      }
    }
  }
}
