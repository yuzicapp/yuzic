import type { Artist } from "@/domain/entities/Artist";
import type { ArtistDetail } from "@/domain/entities/Detail";
import type { Provenance } from "@/domain/identity/Provenance";
import type { NavidromeClient } from "../client";
import { mapAlbum } from "../mapAlbum";
import { mapArtist } from "../mapArtist";
import type { SubsonicResponse } from "../types";

async function fetchArtist(client: NavidromeClient, artistId: string) {
  const raw = await client.request<SubsonicResponse>("getArtist.view", { id: artistId });
  return raw?.["subsonic-response"]?.artist;
}

/**
 * Navidrome's own biography, as plain text. It arrives from whichever agent
 * found one (Deezer needs no key), sometimes with a trailing "Read more on
 * Last.fm" link that reads as noise once the markup is gone.
 */
export function plainBiography(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const text = raw
    .replace(/<a\s[^>]*>[^<]*<\/a>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();
  return text || undefined;
}

/** Album lookups only need the artist's picture. Skip mapping the whole discography. */
export async function getArtist(
  client: NavidromeClient,
  artistId: string,
  provenance: Provenance
): Promise<Artist | null> {
  const artist = await fetchArtist(client, artistId);
  return artist ? mapArtist(artist, provenance) : null;
}

/**
 * A server can return playable albums in getArtist that it leaves out of
 * getAlbumList. Keep them alongside the artist for the detail page (#349).
 *
 * `getArtist` carries no biography; `getArtistInfo2` does, and asking for it
 * is what keeps the app from sending the artist to Last.fm for a bio the
 * server has. The info call is best-effort — an artist without one is still
 * an artist.
 */
export async function getArtistDetail(
  client: NavidromeClient,
  artistId: string,
  provenance: Provenance,
  { includeAlbums = true } = {}
): Promise<ArtistDetail | null> {
  const [dto, info] = await Promise.all([
    fetchArtist(client, artistId),
    client
      .request<SubsonicResponse>("getArtistInfo2.view", { id: artistId, count: 0 })
      .catch(() => null),
  ]);
  if (!dto) return null;

  const biography = plainBiography(info?.["subsonic-response"]?.artistInfo2?.biography);
  const artist = { ...mapArtist(dto, provenance), biography };
  // getArtist doesn't identify each album's folder. With a selection,
  // only the folder-filtered catalog can supply the artist's releases.
  if (!includeAlbums) return { artist };

  const entries = Array.isArray(dto.album) ? dto.album : dto.album ? [dto.album] : [];
  const albums = entries.filter(album => !!album?.id).map(album => {
    const creditId = album.artistId ?? artist.nativeId;
    return mapAlbum(
      { ...album, artistId: creditId, artist: album.artist ?? artist.name },
      { provenance, artistCover: creditId === artist.nativeId ? artist.cover : undefined }
    );
  });
  return {
    artist: { ...artist, albumIds: albums.map(album => album.localId) },
    albums,
  };
}
