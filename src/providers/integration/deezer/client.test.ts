import { createDeezerClient, deezerClient, DeezerApiError } from './client';

const mockFetch = jest.fn();
jest.mock('@/providers/http/fetchWithTimeout', () => ({
  fetchWithTimeout: (...args: unknown[]) => mockFetch(...args),
}));

const respond = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

/**
 * Deezer refuses an over-quota request with 200 OK and an `error` body.
 *
 * Read as a response, that body has no `data`, so the search helpers turned it
 * into an empty list — and cached the empty list for an hour. Typing quickly
 * into "Other sources" spends Deezer's quota in seconds, so a query typed at
 * speed came back empty and stayed empty for that query until the cache
 * expired.
 */
describe('deezerClient.request', () => {
  beforeEach(() => mockFetch.mockReset());

  it('rejects an error body instead of returning it as data', async () => {
    mockFetch.mockReturnValueOnce(respond({ error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 } }));

    const request = deezerClient.request('/search/album?q=x');

    await expect(request).rejects.toBeInstanceOf(DeezerApiError);
    await expect(request).rejects.toMatchObject({ code: 4, message: 'Quota limit exceeded' });
  });

  it('returns a normal body untouched', async () => {
    const body = { data: [{ id: 1 }] };
    mockFetch.mockReturnValueOnce(respond(body));

    await expect(deezerClient.request('/search/album?q=x')).resolves.toEqual(body);
  });

  it('still rejects a non-2xx response', async () => {
    mockFetch.mockReturnValueOnce(respond({}, 503));

    await expect(deezerClient.request('/chart')).rejects.toThrow('Deezer API error (503)');
  });
});

describe('createDeezerClient', () => {
  beforeEach(() => mockFetch.mockReset());

  it('asks the public API when no address is given', async () => {
    mockFetch.mockReturnValueOnce(respond({ data: [] }));

    await createDeezerClient().request('/genre');

    expect(mockFetch).toHaveBeenCalledWith('https://api.deezer.com/genre');
  });

  it('asks a server of your own, path for path, under the root it was given', async () => {
    mockFetch.mockReturnValueOnce(respond({ data: [] }));

    await createDeezerClient({ serverUrl: ' https://nas:8443/deezer/ ' }).request('/chart/0/albums?limit=20');

    expect(mockFetch).toHaveBeenCalledWith('https://nas:8443/deezer/chart/0/albums?limit=20');
  });

  it('treats a blank address as none', async () => {
    mockFetch.mockReturnValueOnce(respond({ data: [] }));

    await createDeezerClient({ serverUrl: '   ' }).request('/genre');

    expect(mockFetch).toHaveBeenCalledWith('https://api.deezer.com/genre');
  });
});
