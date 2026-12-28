/**
 * Groups synced releases, additional playable server albums and external
 * previews for the artist screen. Each group is sorted newest first.
 *
 * Pulled out of `screens/artist/components/Content/index.tsx`'s render so
 * the classification is a pure, independently testable decision rather than
 * something computed inline in a `useMemo` the component owns.
 */
import type { Album } from '@/domain/entities/Album';
import type { CatalogStore } from '@/features/library/catalogStore';
import { matchAlbumToLibrary } from '@/features/library/matchToLibrary';
import { compareByReleaseYearDesc } from './discography';
import { isSingleOrEp } from './releaseKind';

export type ClassifiedDiscography = {
  ownedAlbums: Album[];
  ownedSingles: Album[];
  serverAlbums: Album[];
  unownedAlbums: Album[];
  unownedSingles: Album[];
};

type ExternalDiscography = {
  albums: readonly Album[];
  singles: readonly Album[];
} | null | undefined;

/**
 * @param localAlbums Albums credited to this artist in the library.
 * @param catalog All synced albums, including collaborations credited to
 * another artist, and the tracks used for the singles/EP split.
 * @param externalDiscography What an external source reports for this
 * artist by name, if anything — only its entries not already matched to a
 * playable album surface as "unowned".
 * @param artistAlbums Albums returned with the server's artist detail.
 */
export function classifyDiscography(
  localAlbums: readonly Album[],
  catalog: Pick<CatalogStore, 'albums' | 'songIdsByAlbum'>,
  externalDiscography: ExternalDiscography,
  artistAlbums: readonly Album[] = []
): ClassifiedDiscography {
  // Within one server, ids distinguish editions even when their titles
  // match. Only use metadata matching across sources.
  const owned = [...localAlbums];
  const serverAlbums: Album[] = [];
  const seen = new Set(localAlbums.map(album => album.localId));
  for (const album of artistAlbums) {
    if (seen.has(album.localId)) continue;
    seen.add(album.localId);
    const synced = catalog.albums.get(album.localId);
    if (synced) owned.push(synced);
    else serverAlbums.push(album);
  }

  const ownedAlbums: Album[] = [];
  const ownedSingles: Album[] = [];
  for (const album of owned) {
    const count = catalog.songIdsByAlbum.get(album.localId)?.length ?? 0;
    if (isSingleOrEp(album, count)) ownedSingles.push(album);
    else ownedAlbums.push(album);
  }
  const playable = [...owned, ...serverAlbums];
  const isMissing = (ext: Album) =>
    !matchAlbumToLibrary(
      { externalIds: ext.externalIds, title: ext.title, artistName: ext.artist.name },
      playable
    );
  const unownedAlbums = (externalDiscography?.albums ?? []).filter(isMissing);
  const unownedSingles = (externalDiscography?.singles ?? []).filter(isMissing);

  return {
    ownedAlbums: ownedAlbums.sort(compareByReleaseYearDesc),
    ownedSingles: ownedSingles.sort(compareByReleaseYearDesc),
    serverAlbums: serverAlbums.sort(compareByReleaseYearDesc),
    unownedAlbums: [...unownedAlbums].sort(compareByReleaseYearDesc),
    unownedSingles: [...unownedSingles].sort(compareByReleaseYearDesc),
  };
}
