import { handleDemoRequest, isDemoMode } from './demoApi';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  if (isDemoMode()) {
    const parsedBody =
      typeof options?.body === 'string'
        ? (() => {
            try {
              return JSON.parse(options.body);
            } catch {
              return undefined;
            }
          })()
        : undefined;
    return handleDemoRequest<T>(options?.method || 'GET', url, parsedBody);
  }

  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      msg = parsed.error || text;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
