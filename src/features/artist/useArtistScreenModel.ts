/**
 * Route params -> one canonical artist -> one `ResolvedArtist`.
 *
 * Replaces the artist screen's old `localArtist ?? externalArtist` pair:
 * identity resolution (local-library match, or an external lookup when
 * there is none), the base entity fetch, enrichment
 * (`resolveArtistDetails`), and discography classification all happen here,
 * once, so `ArtistScreen`/`Header`/`Content` render a single model instead
 * of each re-deriving pieces of it.
 */
import { useMemo } from 'react';
import type { Artist } from '@/domain/entities/Artist';
import type { Song } from '@/domain/entities/Song';
import type { ResolvedArtist } from './resolveArtistDetails';
import { useArtist } from '@/features/artist/useArtist';
import { useArtistExternalDiscography } from '@/features/artist/useArtistExternalDiscography';
import { albumsByArtist } from '@/features/library/catalogStore';
import { useCatalogStore } from '@/features/library/useCatalogStore';
import { matchArtistToLibrary } from '@/features/library/matchToLibrary';
import { useExternalArtistLookup } from '@/features/sources/registry';
import { useArtistDetails } from './useArtistDetails';
import { classifyDiscography, type ClassifiedDiscography } from './classifyDiscography';

export type ArtistRouteParams = {
  id?: string;
  source?: string;
  artistId?: string;
  mbid?: string;
  name?: string;
  forceExternal?: string;
};

export type ArtistScreenModel = {
  status: 'loading' | 'not-found' | 'error' | 'ready';
  /** The active server can address this artist, even before any albums sync. */
  isLocal: boolean;
  artist: Artist | null;
  /** True when a local artist is showing persisted-cache data because the
   *  server couldn't be reached. */
  degraded: boolean;
  /** The artist's biography and tags, each the artist's own or — where it
   *  has none — filled from the first enabled `artist.enrich` offer, with
   *  who supplied it. `null` until the artist is known and its resolution
   *  has settled. The picture is not here: covers resolve where they are
   *  drawn (`features/artwork/coverResolution`). */
  resolved: ResolvedArtist | null;
  /** External mode only — a library artist's popular tracks come from
   *  `useArtistTopTracks`, called directly by the section that needs them. */
  topTracks: Song[];
  similarArtists: Artist[];
  discography: ClassifiedDiscography;
  counts: { albums: number; songs: number };
};

export function useArtistScreenModel(params: ArtistRouteParams): ArtistScreenModel {
  const { id, source, artistId, mbid, name, forceExternal } = params;
  const store = useCatalogStore();
  const { artists } = store.catalog;

  // Re-resolved only when the route's own identity params change (a genuine
  // navigation to a different artist) — not when `artists` changes on its
  // own, e.g. a library sync completing in the background must not flip an
  // already-rendered external-only view into local mode underneath the
  // user.
  const resolvedLocalId = useMemo(() => {
    if (id) return id;
    if (forceExternal === 'true') return null;
    if (!name) return null;
    const match = matchArtistToLibrary({ name, externalIds: mbid ? { mbid } : {} }, artists);
    return match?.nativeId ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, forceExternal, name, artistId, mbid]);

  const local = useArtist(resolvedLocalId ?? '');
  const externalEnabled = !resolvedLocalId && !!(artistId || mbid || name);
  const external = useExternalArtistLookup({ enabled: externalEnabled, source, artistId: artistId ?? null, mbid: mbid ?? null, name: name ?? null });

  const isLocal = !!resolvedLocalId;
  const artist: Artist | null = isLocal ? local.artist : (external.data?.artist ?? null);

  const resolved = useArtistDetails(artist);

  const { data: externalDiscography } = useArtistExternalDiscography(
    isLocal ? (artist?.name ?? null) : null,
    isLocal && !!artist
  );

  const discography = useMemo<ClassifiedDiscography>(() => {
    if (isLocal) {
      const localAlbums = artist ? albumsByArtist(store, artist.localId) : [];
      return classifyDiscography(localAlbums, store, externalDiscography, local.serverAlbums);
    }
    // External mode supplies only previews, with the same sorting as above.
    return classifyDiscography([], store, external.data);
  }, [isLocal, artist, store, local.serverAlbums, externalDiscography, external.data]);

  const counts = useMemo(() => ({
    albums: isLocal
      ? discography.ownedAlbums.length + discography.ownedSingles.length + discography.serverAlbums.length
      : discography.unownedAlbums.length + discography.unownedSingles.length,
    // The synced tracks are only a partial total when the server lists
    // additional releases. Leave the song count out of the header then.
    songs: isLocal && artist && !discography.serverAlbums.length
      ? store.songIdsByArtist.get(artist.localId)?.length ?? 0
      : 0,
  }), [isLocal, discography, artist, store]);

  const topTracks = isLocal ? [] : (external.data?.topTracks ?? []);
  const similarArtists = isLocal ? [] : (external.data?.similarArtists ?? []);

  const status: ArtistScreenModel['status'] = (() => {
    if (isLocal) {
      if (local.isLoading) return 'loading';
      if (!local.artist) return local.error ? 'error' : 'not-found';
      return 'ready';
    }
    if (!artistId && !mbid && !name) return 'not-found';
    if (external.isLoading) return 'loading';
    if (external.error || !external.data) return 'error';
    return 'ready';
  })();

  return {
    status,
    isLocal,
    artist,
    degraded: isLocal ? local.degraded : false,
    resolved,
    topTracks,
    similarArtists,
    discography,
    counts,
  };
}
