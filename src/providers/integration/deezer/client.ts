import { fetchWithTimeout } from '@/providers/http/fetchWithTimeout';
import { createRateLimiter } from '@/providers/http/rateLimit';

const PUBLIC_BASE = 'https://api.deezer.com';

/**
 * Deezer's published limit is 50 requests per 5 seconds per client. Spacing
 * calls at that average keeps a burst of search keystrokes inside it.
 */
const DEEZER_MIN_INTERVAL_MS = 100;

/** Where a Deezer-compatible server of your own is, when you run one. */
export type DeezerConfig = { serverUrl?: string };

/** A request Deezer answered and refused — an `error` object in a 200 body. */
export class DeezerApiError extends Error {
  constructor(readonly code: number | undefined, message: string | undefined) {
    super(message ?? `Deezer API error${code !== undefined ? ` (${code})` : ''}`);
    this.name = 'DeezerApiError';
  }
}

type DeezerErrorBody = { error?: { code?: number; message?: string } };

export type DeezerClient = { request<T>(path: string): Promise<T> };

/**
 * A Deezer client that closes over its own address and its own limiter.
 *
 * Without an address it is the public API, exactly as before. With one —
 * a mirror or caching proxy that answers Deezer's API under its own root,
 * `https://host/deezer` — every request goes there instead, path for path.
 * The spacing stays on either way: a server of your own usually forwards to
 * Deezer in the end, and Deezer's limit is the one that counts then.
 */
export function createDeezerClient(config: DeezerConfig = {}): DeezerClient {
  const custom = config.serverUrl?.trim().replace(/\/+$/, '');
  const base = custom || PUBLIC_BASE;
  const limit = createRateLimiter(DEEZER_MIN_INTERVAL_MS);

  async function request<T>(path: string): Promise<T> {
    return limit(async () => {
      const res = await fetchWithTimeout(`${base}${path}`);
      if (!res.ok) throw new Error(`Deezer API error (${res.status})`);
      const body = (await res.json()) as T & DeezerErrorBody;
      // Over quota (code 4) and bad parameters both arrive as 200 OK. Returned
      // as data they read as "nothing found", and the callers cache that.
      if (body && typeof body === 'object' && body.error) {
        throw new DeezerApiError(body.error.code, body.error.message);
      }
      return body as T;
    });
  }

  return { request };
}

/** The public API's client: the one every call shared before addresses existed. */
export const deezerClient = createDeezerClient();
