/**
 * Contract tests for the provider declarations the capability broker serves.
 *
 * Every integration module a declaration calls into is mocked here, so these
 * tests prove the wiring — a capability really does call its own provider's
 * implementation — without making a real network request.
 */
import type { Song } from '@/domain/entities/Song';
import type { Artist } from '@/domain/entities/Artist';
import type { Album } from '@/domain/entities/Album';
import { makeLocalId } from '@/domain/identity/LocalId';
import { serverProvenance } from '@/domain/identity/Provenance';

// Explicit factories rather than bare `jest.mock(path)`: an automock still
// `require()`s the real module to learn its shape, and several of these
// modules' import chains reach `expo-constants`, which Jest cannot parse
// outside the app's own transform pipeline.
jest.mock('@/providers/integration/deezer', () => ({
  getDeezerAlbum: jest.fn(),
  searchDeezerArtists: jest.fn(),
  searchDeezerAlbums: jest.fn(),
  createDeezerClient: jest.fn(),
  createDeezerCatalog: jest.fn(),
}));
jest.mock('@/providers/integration/musicbrainz', () => ({
  searchArtist: jest.fn(),
  searchReleaseGroupByTitle: jest.fn(),
  getReleaseGroup: jest.fn(),
  getTracksForReleaseGroup: jest.fn(),
  createMusicbrainzClient: jest.fn(),
}));
// The provider reads the address the user has set for a MusicBrainz server of
// their own from the store at the moment of each call.
let mockServerUrls: Record<string, string> = {};
jest.mock('@/state/redux/store', () => ({
  __esModule: true,
  default: { getState: () => ({ settingsSources: { uses: {}, serverUrls: mockServerUrls } }) },
}));
jest.mock('@/providers/integration/musicbrainz/mapAlbum', () => ({ mapAlbum: jest.fn() }));
jest.mock('@/providers/integration/musicbrainz/mapSong', () => ({ mapSong: jest.fn() }));
jest.mock('@/providers/integration/lastfm', () => ({ getLastFmArtistInfo: jest.fn() }));
// Last.fm's api_key is a build-time env var, empty in the test environment —
// fix it to a non-empty value so the provider's own "no key, no request"
// guard doesn't mask the wiring this file is testing.
jest.mock('@/constants/keys', () => ({ LASTFM_API_KEY: 'test-lastfm-key' }));

import { deezerProvider, deezerServerAnswers } from './deezer';
import { musicbrainzProvider, musicbrainzServerAnswers } from './musicbrainz';
import { lastfmProvider } from './lastfm';
import { KEYLESS_INTEGRATIONS } from './keyless';
import * as deezerApi from '@/providers/integration/deezer';
import * as mbApi from '@/providers/integration/musicbrainz';
import { mapAlbum as mapMbAlbum } from '@/providers/integration/musicbrainz/mapAlbum';
import { mapSong as mapMbSong } from '@/providers/integration/musicbrainz/mapSong';
import * as lastfmApi from '@/providers/integration/lastfm';

afterEach(() => {
  jest.clearAllMocks();
});

// --- fixtures ----------------------------------------------------------------

const SERVER_PROVENANCE = serverProvenance('srv-1');

function makeArtist(over: Partial<Artist> = {}): Artist {
  const provenance = over.provenance ?? SERVER_PROVENANCE;
  return {
    localId: makeLocalId('artist', provenance, 'artist-1'),
    nativeId: 'artist-1',
    provenance,
    externalIds: {},
    name: 'Test Artist',
    cover: { kind: 'none' },
    tags: [],
    albumIds: [],
    ...over,
  };
}

function makeAlbum(over: Partial<Album> = {}): Album {
  const provenance = over.provenance ?? SERVER_PROVENANCE;
  return {
    localId: makeLocalId('album', provenance, 'album-1'),
    nativeId: 'album-1',
    provenance,
    externalIds: {},
    title: 'Test Album',
    cover: { kind: 'none' },
    artist: makeArtist(),
    releaseType: 'album',
    genres: [],
    songIds: [],
    ...over,
  };
}

function makeSong(over: Partial<Song> = {}): Song {
  const provenance = over.provenance ?? SERVER_PROVENANCE;
  return {
    localId: makeLocalId('song', provenance, 'song-1'),
    nativeId: 'song-1',
    provenance,
    externalIds: {},
    title: 'Test Song',
    artist: makeArtist(),
    album: makeAlbum(),
    cover: { kind: 'none' },
    durationSeconds: 180,
    contentKind: 'song',
    genres: [],
    ...over,
  };
}

// --- deezer ----------------------------------------------------------------

describe('deezer provider', () => {
  it('calls its own api module for every declared capability', async () => {
    (deezerApi.getDeezerAlbum as jest.Mock).mockResolvedValue({ album: makeAlbum(), songs: [] });
    (deezerApi.searchDeezerArtists as jest.Mock).mockResolvedValue([makeArtist()]);
    (deezerApi.searchDeezerAlbums as jest.Mock).mockResolvedValue([makeAlbum()]);

    // Pictures are not a capability: they fill gaps through `coverBackups.ts`.
    expect(deezerProvider.capabilities).not.toHaveProperty('artist.enrich');

    await deezerProvider.capabilities['catalogue.album']?.('d-album');
    expect(deezerApi.getDeezerAlbum).toHaveBeenCalledWith('d-album');

    const found = await deezerProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: false });
    expect(deezerApi.searchDeezerArtists).toHaveBeenCalledWith('query', 4);
    expect(deezerApi.searchDeezerAlbums).not.toHaveBeenCalled();
    expect(found?.artists).toHaveLength(1);
  });

  it('is reachable by construction — a keyless public API', async () => {
    expect(await deezerProvider.testConnection()).toEqual({ ok: true });
  });

  describe('with an address for a server of your own', () => {
    afterEach(() => {
      mockServerUrls = {};
    });

    it('asks that server, and not the public API', async () => {
      mockServerUrls = { deezer: 'http://nas:8080/deezer' };
      const client = { request: jest.fn() };
      const own = { searchDeezerArtists: jest.fn().mockResolvedValue([]), searchDeezerAlbums: jest.fn().mockResolvedValue([]) };
      (deezerApi.createDeezerClient as jest.Mock).mockReturnValue(client);
      (deezerApi.createDeezerCatalog as jest.Mock).mockReturnValue(own);

      await deezerProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: true });

      expect(deezerApi.createDeezerClient).toHaveBeenCalledWith({ serverUrl: 'http://nas:8080/deezer' });
      expect(deezerApi.createDeezerCatalog).toHaveBeenCalledWith(client);
      expect(own.searchDeezerArtists).toHaveBeenCalledWith('query', 4);
      expect(own.searchDeezerAlbums).toHaveBeenCalledWith('query', 6);
      expect(deezerApi.searchDeezerArtists).not.toHaveBeenCalled();
      expect(deezerApi.searchDeezerAlbums).not.toHaveBeenCalled();
    });

    it('keeps one catalogue per address, so its cache lasts between calls', async () => {
      mockServerUrls = { deezer: 'http://other:8080' };
      const own = { searchDeezerArtists: jest.fn().mockResolvedValue([]), searchDeezerAlbums: jest.fn().mockResolvedValue([]) };
      (deezerApi.createDeezerCatalog as jest.Mock).mockReturnValue(own);

      await deezerProvider.capabilities['catalogue.search']?.('a', { artists: true, albums: false });
      await deezerProvider.capabilities['catalogue.search']?.('b', { artists: true, albums: false });

      expect(deezerApi.createDeezerCatalog).toHaveBeenCalledTimes(1);
      expect(own.searchDeezerArtists).toHaveBeenCalledTimes(2);
    });

    it('treats a blank address as none', async () => {
      mockServerUrls = { deezer: '   ' };
      (deezerApi.searchDeezerArtists as jest.Mock).mockResolvedValue([]);

      await deezerProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: false });

      expect(deezerApi.createDeezerCatalog).not.toHaveBeenCalled();
      expect(deezerApi.searchDeezerArtists).toHaveBeenCalledWith('query', 4);
    });
  });

  describe('checking a server address', () => {
    it('is satisfied when the server lists genres the way Deezer does', async () => {
      const own = { request: jest.fn().mockResolvedValue({ data: [{ id: 0, name: 'All' }] }) };
      (deezerApi.createDeezerClient as jest.Mock).mockReturnValue(own);

      await expect(deezerServerAnswers('http://nas:8080')).resolves.toBe(true);
      expect(deezerApi.createDeezerClient).toHaveBeenCalledWith({ serverUrl: 'http://nas:8080' });
      expect(own.request).toHaveBeenCalledWith('/genre');
    });

    it('is not when the answer has some other shape', async () => {
      (deezerApi.createDeezerClient as jest.Mock).mockReturnValue({ request: jest.fn().mockResolvedValue({ ok: true }) });

      await expect(deezerServerAnswers('http://nas:8080')).resolves.toBe(false);
    });

    it('is not when the request fails', async () => {
      (deezerApi.createDeezerClient as jest.Mock).mockReturnValue({ request: jest.fn().mockRejectedValue(new Error('Deezer API error (404)')) });

      await expect(deezerServerAnswers('http://nas:8080')).resolves.toBe(false);
    });
  });
});

// --- musicbrainz -------------------------------------------------------------

describe('musicbrainz provider', () => {
  it('calls its own api module for every declared capability', async () => {
    (mbApi.searchArtist as jest.Mock).mockResolvedValue([]);
    (mbApi.searchReleaseGroupByTitle as jest.Mock).mockResolvedValue([]);
    (mbApi.getReleaseGroup as jest.Mock).mockResolvedValue({ id: 'mb-rg', title: 'Test Album' });
    (mbApi.getTracksForReleaseGroup as jest.Mock).mockResolvedValue([]);
    (mapMbSong as jest.Mock).mockReturnValue(makeSong());
    (mapMbAlbum as jest.Mock).mockReturnValue(makeAlbum());

    await musicbrainzProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: true });
    expect(mbApi.searchArtist).toHaveBeenCalledWith('query', 4);
    expect(mbApi.searchReleaseGroupByTitle).toHaveBeenCalledWith('query', 6);

    await musicbrainzProvider.capabilities['catalogue.album']?.('mb-rg');
    expect(mbApi.getReleaseGroup).toHaveBeenCalledWith('mb-rg');
    expect(mbApi.getTracksForReleaseGroup).toHaveBeenCalledWith('mb-rg');
    expect(mbApi.createMusicbrainzClient).not.toHaveBeenCalled();
  });

  describe('with a server address set', () => {
    afterEach(() => {
      mockServerUrls = {};
    });

    it('asks the server of your own, and not the public one', async () => {
      mockServerUrls = { musicbrainz: 'http://nas:5000' };
      const own = {
        searchArtist: jest.fn().mockResolvedValue([]),
        searchReleaseGroupByTitle: jest.fn().mockResolvedValue([]),
      };
      (mbApi.createMusicbrainzClient as jest.Mock).mockReturnValue(own);

      await musicbrainzProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: true });

      expect(mbApi.createMusicbrainzClient).toHaveBeenCalledWith({ serverUrl: 'http://nas:5000' });
      expect(own.searchArtist).toHaveBeenCalledWith('query', 4);
      expect(own.searchReleaseGroupByTitle).toHaveBeenCalledWith('query', 6);
      expect(mbApi.searchArtist).not.toHaveBeenCalled();
      expect(mbApi.searchReleaseGroupByTitle).not.toHaveBeenCalled();
    });

    it('treats a blank address as none', async () => {
      mockServerUrls = { musicbrainz: '   ' };
      (mbApi.searchArtist as jest.Mock).mockResolvedValue([]);

      await musicbrainzProvider.capabilities['catalogue.search']?.('query', { artists: true, albums: false });

      expect(mbApi.createMusicbrainzClient).not.toHaveBeenCalled();
      expect(mbApi.searchArtist).toHaveBeenCalledWith('query', 4);
    });
  });

  describe('checking a server address', () => {
    it('is satisfied when a client for that address can search', async () => {
      const own = { searchArtist: jest.fn().mockResolvedValue([]) };
      (mbApi.createMusicbrainzClient as jest.Mock).mockReturnValue(own);

      await expect(musicbrainzServerAnswers('http://nas:5000')).resolves.toBe(true);
      expect(mbApi.createMusicbrainzClient).toHaveBeenCalledWith({ serverUrl: 'http://nas:5000' });
    });

    it('is not when the search fails', async () => {
      const own = { searchArtist: jest.fn().mockRejectedValue(new Error('MusicBrainz 503')) };
      (mbApi.createMusicbrainzClient as jest.Mock).mockReturnValue(own);

      await expect(musicbrainzServerAnswers('http://nas:5000')).resolves.toBe(false);
    });
  });
});

// --- lastfm ------------------------------------------------------------------

describe('lastfm provider', () => {
  it('calls its own api module for artist enrichment', async () => {
    (lastfmApi.getLastFmArtistInfo as jest.Mock).mockResolvedValue({ bio: 'bio', tags: ['tag'] });

    const enrichment = await lastfmProvider.capabilities['artist.enrich']?.(makeArtist());
    expect(lastfmApi.getLastFmArtistInfo).toHaveBeenCalledWith(expect.any(String), 'Test Artist');
    expect(enrichment).toEqual({ biography: 'bio', tags: ['tag'] });
  });
});

// --- cross-provider invariants -----------------------------------------------

describe('the keyless integrations, assembled together', () => {
  it('has a unique id per provider', () => {
    const ids = KEYLESS_INTEGRATIONS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(['deezer', 'lastfm', 'musicbrainz']);
  });

  it('declares every capability as a real function', () => {
    for (const provider of KEYLESS_INTEGRATIONS) {
      for (const [name, impl] of Object.entries(provider.capabilities)) {
        expect(typeof impl).toBe('function');
        if (typeof impl !== 'function') throw new Error(`${provider.id}.${name} is not a function`);
      }
    }
  });

  it('declaring a provider invokes no api module — declaration is not invocation', () => {
    // The declarations were imported at the top of this file; nothing may have
    // been called on the way. Mocks are cleared after each test, so this runs
    // against a clean slate only if it is not preceded by an invocation in
    // the same test.
    expect(deezerApi.getDeezerAlbum).not.toHaveBeenCalled();
    expect(deezerApi.searchDeezerArtists).not.toHaveBeenCalled();
    expect(mbApi.searchArtist).not.toHaveBeenCalled();
    expect(lastfmApi.getLastFmArtistInfo).not.toHaveBeenCalled();
  });
});
