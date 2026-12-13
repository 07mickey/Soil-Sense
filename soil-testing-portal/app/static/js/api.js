let csrfTokenCache = "";

export async function ensureCsrfToken(forceRefresh = false) {
  if (csrfTokenCache && !forceRefresh) return csrfTokenCache;
  const res = await fetch("/api/auth/csrf-token", { credentials: "include" });
  if (!res.ok) throw new Error("Unable to initialize security token.");
  const data = await res.json();
  csrfTokenCache = data.csrf_token || "";
  return csrfTokenCache;
}

export function setCsrfToken(token) {
  if (token) csrfTokenCache = token;
}

export function clearCsrfToken() {
  csrfTokenCache = "";
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (!isFormData) headers["Content-Type"] = "application/json";

  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    headers["X-CSRF-Token"] = await ensureCsrfToken();
  }

  let res;
  try {
    res = await fetch(path, { credentials: "include", ...options, headers });
  } catch {
    throw new Error("Unable to connect to the Soil Sense server. Please try again.");
  }

  const payload = await res.json().catch(() => null);
  if (payload?.csrf_token) setCsrfToken(payload.csrf_token);

  if (!res.ok) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      payload?.detail ||
      `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = payload?.error?.code;
    throw err;
  }

  return payload;
}
