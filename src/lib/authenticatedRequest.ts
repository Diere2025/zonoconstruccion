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
