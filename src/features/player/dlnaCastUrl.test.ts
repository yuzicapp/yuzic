import { makeLocalId } from '@/domain/identity/LocalId';
import { CAST_LOCAL_ONLY, CAST_NEEDS_AUTH, dlnaCastUrl, type CastUrlDeps } from './dlnaCastUrl';
import type { MediaItem } from './mediaItem';

const SERVER = 'HqNa0-JvCgtAj9O95lDdU';
const songId = (nativeId: string, serverId = SERVER) =>
  makeLocalId('song', { origin: 'server', serverId }, nativeId);

function deps(overrides: Partial<CastUrlDeps> = {}): CastUrlDeps {
  return {
    activeServerId: SERVER,
    streamUrlFor: nativeId => `https://music.test/rest/stream?id=${nativeId}&t=tok&s=salt`,
    needsHeaders: () => false,
    ...overrides,
  };
}

describe('dlnaCastUrl', () => {
  it('casts a streamed track with the URL the phone plays', () => {
    const item: MediaItem = { mediaId: songId('a1'), url: 'https://music.test/rest/stream?id=a1&t=x' };
    expect(dlnaCastUrl(item, deps())).toEqual({ ok: true, url: 'https://music.test/rest/stream?id=a1&t=x' });
  });

  it('never sends a downloaded file to the renderer, but streams it from the server instead', () => {
    const local = 'file:///data/user/0/com.example/files/downloads/audio/song.mp3';
    for (const url of [{ uri: local }, local, '/data/user/0/com.example/files/downloads/audio/song.mp3']) {
      const result = dlnaCastUrl({ mediaId: songId('4KN6lpdZuhZhS5qJQ7iDYX'), url }, deps());
      expect(result).toEqual({ ok: true, url: 'https://music.test/rest/stream?id=4KN6lpdZuhZhS5qJQ7iDYX&t=tok&s=salt' });
    }
  });

  it('fails instead of casting a local file it cannot stream from the active server', () => {
    const file = { uri: 'file:///downloads/song.mp3' };
    expect(dlnaCastUrl({ mediaId: songId('a1', 'other-server'), url: file }, deps())).toEqual({ ok: false, reason: CAST_LOCAL_ONLY });
    expect(dlnaCastUrl({ mediaId: 'not-a-local-id', url: file }, deps())).toEqual({ ok: false, reason: CAST_LOCAL_ONLY });
    expect(dlnaCastUrl({ url: file }, deps())).toEqual({ ok: false, reason: CAST_LOCAL_ONLY });
    expect(dlnaCastUrl({ mediaId: songId('a1'), url: file }, deps({ streamUrlFor: () => '' }))).toEqual({ ok: false, reason: CAST_LOCAL_ONLY });
    expect(dlnaCastUrl({ mediaId: songId('a1'), url: file }, deps({ activeServerId: undefined }))).toEqual({ ok: false, reason: CAST_LOCAL_ONLY });
  });

  it('refuses header-authenticated streams, played or rebuilt', () => {
    const streamed: MediaItem = { mediaId: songId('a1'), url: 'https://plex.test/a1', headers: { Authorization: 'Basic x' } };
    expect(dlnaCastUrl(streamed, deps())).toEqual({ ok: false, reason: CAST_NEEDS_AUTH });
    const downloaded: MediaItem = { mediaId: songId('a1'), url: { uri: 'file:///downloads/a1.mp3' } };
    expect(dlnaCastUrl(downloaded, deps({ needsHeaders: () => true }))).toEqual({ ok: false, reason: CAST_NEEDS_AUTH });
  });

  it('has nothing to cast without a track', () => {
    expect(dlnaCastUrl(null, deps()).ok).toBe(false);
    expect(dlnaCastUrl({ mediaId: songId('a1'), url: '' }, deps()).ok).toBe(false);
  });
});
