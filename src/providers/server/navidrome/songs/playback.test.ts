import { createNavidromeAdapter } from '..';

const mockServerFetch = jest.fn();
jest.mock('@/features/mtls/serverFetch', () => ({
  serverFetch: (...args: unknown[]) => mockServerFetch(...args),
}));

function setup(extensions: string[]) {
  const requests: URL[] = [];
  mockServerFetch.mockReset().mockImplementation(async (url: string) => {
    requests.push(new URL(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        'subsonic-response': {
          status: 'ok',
          openSubsonicExtensions: extensions.map(name => ({ name, versions: [1] })),
        },
      }),
    };
  });
  const { songs } = createNavidromeAdapter({
    id: 'navidrome-1', type: 'navidrome', serverUrl: 'https://music.example',
    username: 'test', auth: { password: 'test' }, isAuthenticated: true,
  });
  return { songs, requests };
}

describe('Navidrome playback reporting', () => {
  it('updates presence without counting the same listen twice', async () => {
    const { songs, requests } = setup(['playbackReport']);
    await songs.reportNowPlaying!('track');
    await songs.reportPlaybackProgress!('track', 4321, true);
    await songs.reportPlaybackProgress!('track', 4321, false);
    await songs.scrobble('track', 1_760_000_000_000);
    await songs.reportPlaybackStop!('track', 125000);

    const reports = requests.filter(url => url.pathname === '/rest/reportPlayback.view');
    expect(reports.map(({ searchParams: p }) => [
      p.get('mediaId'), p.get('mediaType'), p.get('state'), p.get('positionMs'), p.get('ignoreScrobble'),
    ])).toEqual([
      ['track', 'song', 'paused', '4321', 'true'],
      ['track', 'song', 'playing', '4321', 'true'],
      ['track', 'song', 'stopped', '125000', 'true'],
    ]);
    expect(requests.filter(url => url.pathname === '/rest/getOpenSubsonicExtensions.view')).toHaveLength(1);
    expect(requests.filter(url => url.pathname === '/rest/scrobble.view')
      .map(url => url.searchParams.get('submission'))).toEqual(['false', 'true']);
  });

  it('keeps plain Subsonic now-playing when the extension is absent', async () => {
    const { songs, requests } = setup(['formPost']);
    await songs.reportNowPlaying!('track');
    await songs.reportPlaybackProgress!('track', 3000, true);
    await songs.reportPlaybackStop!('track', 3000);
    expect(requests.map(url => url.pathname)).toEqual([
      '/rest/scrobble.view', '/rest/getOpenSubsonicExtensions.view',
    ]);
    expect(requests[0].searchParams.get('submission')).toBe('false');
  });

  it('does not send an episode id as a song', async () => {
    const { songs, requests } = setup(['playbackReport']);
    await songs.reportPlaybackProgress!('podcast:ep1', 1000, true);
    await songs.reportPlaybackStop!('podcast:ep1', 1000);
    expect(requests).toHaveLength(0);
  });

  it('sends a resume after an outstanding pause, even if the pause fails', async () => {
    const { songs, requests } = setup(['playbackReport']);
    await songs.reportPlaybackProgress!('track', 0, false);
    let failPause!: (error: Error) => void;
    mockServerFetch.mockReturnValueOnce(new Promise((_, reject) => { failPause = reject; }));
    const pause = songs.reportPlaybackProgress!('track', 4000, true);
    const resume = songs.reportPlaybackProgress!('track', 4000, false);

    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mockServerFetch).toHaveBeenCalledTimes(3);
    failPause(new Error('offline'));
    await expect(pause).rejects.toThrow('offline');
    await resume;
    expect(requests[2].searchParams.get('state')).toBe('playing');
  });
});
