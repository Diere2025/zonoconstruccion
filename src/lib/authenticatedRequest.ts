/** Never expose upstream HTML (including proxy diagnostics) as a user-facing error. */
export function requestErrorMessage(error: unknown): string {
  const detail = error && typeof error === 'object' ? error as {message?: unknown; details?: unknown} : null;
  const message = typeof error === 'string' ? error : detail?.message || detail?.details;
  if (typeof message !== 'string' || !message.trim()) return 'No se pudo completar la operación.';
  if (/<\s*(?:!doctype|html|head|body|script|title|div|span)\b/i.test(message)
    || /fetch failed|failed to fetch|networkerror|timeout|timed out|ECONN/i.test(message)) {
    return 'El servicio de datos no responde temporalmente. Volvé a intentar en unos momentos.';
  }
  return message;
}

/** Share concurrent reads and token renewal; never retry permission or server failures. */
export function createAuthenticatedRequester(client: any, fetcher: typeof fetch = fetch) {
  const reads = new Map<string, Promise<any>>();
  let renewal: Promise<any> | null = null;

  async function request(url: string, options?: RequestInit) {
    const send = (token: string) => {
      const headers = new Headers(options?.headers);
      if (typeof FormData !== 'undefined' && options?.body instanceof FormData) headers.delete('Content-Type');
      else headers.set('Content-Type', 'application/json');
      headers.set('Authorization', `Bearer ${token}`);
      return fetcher(url, { ...options, cache: 'no-store', headers }).catch(() => {
        throw new Error('El servicio de datos no responde temporalmente. Volvé a intentar en unos momentos.');
      });
    };
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) throw new Error('La sesión venció. Volvé a ingresar.');
    let response = await send(session.access_token);
    if (response.status === 401) {
      const { data: { session: latest } } = await client.auth.getSession();
      let next = latest;
      if (latest?.access_token === session.access_token) {
        if (!renewal) {
          renewal = client.auth.refreshSession().finally(() => { renewal = null; });
        }
        const refreshed = await renewal;
        next = refreshed.data?.session;
      }
      if (next?.access_token) response = await send(next.access_token);
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error(response.ok
        ? 'El servicio devolvió una respuesta inválida. Volvé a intentar.'
        : 'El servicio de datos no responde temporalmente. Volvé a intentar en unos momentos.');
    }
    if (!response.ok) {
      const error = payload?.error;
      throw new Error(requestErrorMessage(error));
    }
    return payload;
  }

  return (url: string, options?: RequestInit): Promise<any> => {
    if ((options?.method || 'GET').toUpperCase() !== 'GET') return request(url, options);
    // Only identical reads with default options are shared; mutations always run separately.
    if (options) return request(url, options);
    const pending = reads.get(url);
    if (pending) return pending;
    const result = request(url).finally(() => { reads.delete(url); });
    reads.set(url, result);
    return result;
  };
}

type CacheEntry = { value: any; expiresAt: number };
type CachedRequester = {
  request: (url: string, options?: RequestInit) => Promise<any>;
  cache: Map<string, CacheEntry>;
};

const sharedRequesters = new WeakMap<object, CachedRequester>();

function defaultCacheTtlMs(url: string): number {
  if (url === '/api/admin/financial-operations') return 180_000;
  if (url === '/api/admin/financial-classification-catalog') return 180_000;
  if (url.startsWith('/api/admin/finanzas-data?action=init')) return 120_000;
  if (url.startsWith('/api/admin/finanzas-data?action=supplier-pending-purchases')) return 60_000;
  if (url.startsWith('/api/admin/finanzas-data?action=route-sheets')) return 180_000;
  return 0;
}

/** Share in-flight reads and short-TTL catalog responses across components using the same client. */
export function sharedAuthenticatedRequester(client: object, fetcher: typeof fetch = fetch) {
  let entry = sharedRequesters.get(client);
  if (!entry) {
    const base = createAuthenticatedRequester(client, fetcher);
    const cache = new Map<string, CacheEntry>();
    const request = async (url: string, options?: RequestInit): Promise<any> => {
      const method = (options?.method || 'GET').toUpperCase();
      if (method !== 'GET') {
        const result = await base(url, options);
        invalidateAuthenticatedCache(client);
        return result;
      }
      const ttl = options ? 0 : defaultCacheTtlMs(url);
      if (ttl > 0) {
        const hit = cache.get(url);
        if (hit && hit.expiresAt > Date.now()) return hit.value;
      }
      const result = await base(url, options);
      if (ttl > 0) cache.set(url, { value: result, expiresAt: Date.now() + ttl });
      return result;
    };
    entry = { request, cache };
    sharedRequesters.set(client, entry);
  }
  return entry.request;
}

export function invalidateAuthenticatedCache(client: object, prefix?: string) {
  const entry = sharedRequesters.get(client);
  if (!entry) return;
  if (!prefix) {
    entry.cache.clear();
    return;
  }
  for (const key of entry.cache.keys()) {
    if (key.startsWith(prefix)) entry.cache.delete(key);
  }
}
