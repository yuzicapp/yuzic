import type { DeezerClient } from '../client';
import type { Album } from '@/domain/entities/Album';
import type { DeezerPreviewTrack } from '../types';

// Re-exported: mapSong.ts and existing consumers import this type from
// wherever `searchAlbumPreviews` (below) is declared. The type itself lives
// in `../types` to avoid an import cycle (catalog -> mapSong -> here ->
// catalog) — see that module's doc comment. For the same reason this module
// takes its client and album resolver as arguments rather than importing the
// catalogue, which builds it.
export type { DeezerPreviewTrack } from '../types';

type DeezerAlbumSearchResult = {
  id: number;
  title: string;
  artist: { name: string };
};

type DeezerSearchResponse = {
  data: DeezerAlbumSearchResult[];
};

type DeezerTracksResponse = {
  data: DeezerPreviewTrack[];
};

/**
 * The album-preview lookup for one client, using that client's own album
 * resolution so both halves of it ask the same server.
 */
export function createAlbumPreviewSearch(
  client: DeezerClient,
  resolveDeezerAlbum: (artist: string, title: string) => Promise<Album | null>
) {
  async function searchAlbum(query: string): Promise<DeezerAlbumSearchResult | null> {
    const res = await client.request<DeezerSearchResponse>(
      `/search/album?q=${encodeURIComponent(query)}&limit=5`
    );
    return res.data?.[0] ?? null;
  }

  /**
   * Searches Deezer for an album by artist + title, then fetches its tracks
   * with 30s preview URLs. Returns an empty array if nothing is found.
   *
   * Strategy:
   * 1. Advanced search: artist:"X" album:"Y"  — most precise
   * 2. Fallback: plain "artist album" query    — handles punctuation/formatting differences
   */
  async function searchAlbumPreviews(
    artist: string,
    albumTitle: string
  ): Promise<DeezerPreviewTrack[]> {
    const resolved = await resolveDeezerAlbum(artist, albumTitle);
    let album = resolved
      ? { id: Number(resolved.nativeId), title: resolved.title, artist: { name: resolved.artist.name } }
      : null;

    album ??=
      await searchAlbum(`artist:"${artist}" album:"${albumTitle}"`) ??
      await searchAlbum(`${artist} ${albumTitle}`);

    if (!album) return [];

    const tracksRes = await client.request<DeezerTracksResponse>(
      `/album/${album.id}/tracks`
    );

    return tracksRes.data?.filter(t => !!t.preview) ?? [];
  }

  return searchAlbumPreviews;
}
