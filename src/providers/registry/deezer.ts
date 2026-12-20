/**
 * Deezer as an integration provider.
 *
 * Keyless public API (`auth: { tier: 'none' }`), same as the source registry
 * it replaces — no client to inject, so this is a plain declaration rather
 * than a factory. Every capability below calls into the
 * `src/providers/integration/deezer` catalogue for the server the user has
 * chosen (see `currentDeezer`); the only request made here is the address
 * check.
 */
import * as deezer from '@/providers/integration/deezer';
import type { DeezerCatalog } from '@/providers/integration/deezer';
import { sourceColor } from '@/constants/design';
import { selectSourceServerUrls } from '@/features/settings/sources/state';
import store from '@/state/redux/store';
import type { IntegrationProvider } from '../contracts/Provider';

/** The catalogue for the last address asked for, kept so its cache survives between calls. */
let custom: { serverUrl: string; catalog: DeezerCatalog } | null = null;

/**
 * The catalogue for the server the user has chosen: their own when they have
 * set an address for it, the public API otherwise.
 *
 * Read at the moment of the call, like MusicBrainz's, so a change in Settings
 * applies to the next request. Unlike MusicBrainz's, a catalogue holds a
 * cache and a limiter, so the one for an address is kept until the address
 * changes rather than built per call.
 */
export function currentDeezer(): DeezerCatalog {
  const serverUrl = selectSourceServerUrls(store.getState()).deezer?.trim();
  if (!serverUrl) return deezer;
  if (custom?.serverUrl !== serverUrl) {
    custom = { serverUrl, catalog: deezer.createDeezerCatalog(deezer.createDeezerClient({ serverUrl })) };
  }
  return custom.catalog;
}

/**
 * Whether a server answers like Deezer's API does, asked with the same client
 * the app will use for it: the genre list is the smallest request whose
 * answer has a known shape.
 */
export async function deezerServerAnswers(serverUrl: string): Promise<boolean> {
  try {
    const genres = await deezer.createDeezerClient({ serverUrl }).request<{ data?: unknown }>('/genre');
    return Array.isArray(genres?.data);
  } catch {
    return false;
  }
}

export const deezerProvider: IntegrationProvider = {
  kind: 'integration',
  id: 'deezer',
  // No dedicated icon asset exists for Deezer today (checked assets/images —
  // only server logos and lidarr/slskd are there). `icon: 0` is the same
  // placeholder the contract's own broker test uses for a provider with no
  // real asset, rather than inventing one.
  presentation: { nameKey: 'settings.sources.deezer.name', icon: 0, color: sourceColor.deezer },
  auth: { tier: 'none' },
  // Its pictures fill gaps through `coverBackups.ts`, not a capability here.
  capabilities: {
    'catalogue.search': async (query, kinds) => {
      const [artists, albums] = await Promise.all([
        kinds.artists ? currentDeezer().searchDeezerArtists(query, 4) : Promise.resolve([]),
        kinds.albums ? currentDeezer().searchDeezerAlbums(query, 6) : Promise.resolve([]),
      ]);
      return {
        // Deezer has no second line worth showing for an artist, and an
        // album's is its artist. Both are this catalogue's own choice.
        artists: artists.map(entity => ({ entity, subtitle: '' })),
        albums: albums.map(entity => ({ entity, subtitle: entity.artist.name })),
      };
    },
    'catalogue.album': async nativeId => currentDeezer().getDeezerAlbum(nativeId),
  },
  // Keyless public API, reachable by construction — matches
  // `trivialTestConnection` in the source registry this replaces.
  testConnection: async () => ({ ok: true }),
};
