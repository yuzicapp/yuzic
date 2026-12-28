import { useMemo } from 'react'
import { useSelector } from 'react-redux'

import { useAlbums } from '@/features/album/useAlbums'
import { useArtists } from '@/features/artist/useArtists'
import { usePlaylists } from '@/features/playlist/usePlaylists'
import { useTracks } from '@/features/song/useTracks'
import { useCatalogStore } from './useCatalogStore'
import { useDownloadedItems } from './useDownloadedItems'
import {
  selectSongLastPlayedAt,
  selectSongPlayCounts,
  selectAlbumLastPlayedAt,
  selectAlbumPlayCounts,
  selectArtistLastPlayedAt,
  selectArtistPlayCounts,
  selectPlaylistLastPlayedAt,
  selectPlaylistPlayCounts,
} from '@/state/redux/selectors/statsSelectors'
import { selectActiveServerId } from '@/state/redux/selectors/serversSelectors'
import { selectRatingOverrides } from '@/state/redux/slices/ratingsSlice'
import {
  EMPTY_RATINGS,
  EMPTY_SORT_STATS,
  sortItems,
  usesPlayStats,
  usesRatings,
  type LibraryCollectionType,
  type LibraryItem,
  type SortOrder,
  type SortStats,
} from './librarySort'

/**
 * The library list for one entity type, or the mixed list when given none.
 *
 * Shared by the library tab and the per-type screens so both read the same
 * data and order it the same way.
 */
type LibraryItemsResult = {
  items: LibraryItem[]
  /** True until the data this type needs has arrived. Distinguishes a library
   * that is still syncing from one that is genuinely empty. */
  isLoading: boolean
}

export function useLibraryItems(
  type: LibraryCollectionType | null,
  sortOrder: SortOrder
): LibraryItemsResult {
  const songLastPlayed = useSelector(selectSongLastPlayedAt)
  const songPlays = useSelector(selectSongPlayCounts)
  const albumLastPlayed = useSelector(selectAlbumLastPlayedAt)
  const albumPlays = useSelector(selectAlbumPlayCounts)
  const artistLastPlayed = useSelector(selectArtistLastPlayedAt)
  const artistPlays = useSelector(selectArtistPlayCounts)
  const playlistLastPlayed = useSelector(selectPlaylistLastPlayedAt)
  const playlistPlays = useSelector(selectPlaylistPlayCounts)

  const { albums, isLoading: albumsLoading } = useAlbums()
  const { artists, isLoading: artistsLoading } = useArtists()
  const { playlists, isLoading: playlistsLoading } = usePlaylists()
  const { tracks, isLoading: tracksLoading } = useTracks()
  const catalog = useCatalogStore()
  const downloaded = useDownloadedItems(catalog, type === 'downloaded')

  const stats = useMemo<SortStats>(
    () => ({
      songLastPlayed, songPlays, albumLastPlayed, albumPlays,
      artistLastPlayed, artistPlays, playlistLastPlayed, playlistPlays,
    }),
    [
      songLastPlayed, songPlays, albumLastPlayed, albumPlays,
      artistLastPlayed, artistPlays, playlistLastPlayed, playlistPlays,
    ],
  )

  // Orders that ignore play data get the stable empty constant, so the list
  // doesn't recompute every time a song is played.
  const statsForSort = usesPlayStats(sortOrder) ? stats : EMPTY_SORT_STATS

  // Same trick for the ratings the user has written since the last sync: only
  // the one order that reads them pays for re-sorting when one changes.
  const serverId = useSelector(selectActiveServerId)
  const ratingOverrides = useSelector(selectRatingOverrides(serverId ?? undefined))
  const ratingsForSort = usesRatings(sortOrder) ? ratingOverrides : EMPTY_RATINGS

  // Only the sources this type actually draws from: a slow track sync must not
  // make the albums screen look like it is still loading.
  const isLoading = (() => {
    switch (type) {
      case 'playlists': return playlistsLoading
      case 'albums': return albumsLoading
      case 'artists': return artistsLoading
      case 'tracks': return tracksLoading
      case 'downloaded': return albumsLoading || playlistsLoading || tracksLoading
      default: return albumsLoading || artistsLoading || playlistsLoading
    }
  })()

  /**
   * The entities wrapped as `LibraryItem`s, memoised apart from the sort.
   *
   * These two used to be one memo, so changing the sort order rebuilt every
   * wrapper: on a 90,000 track library that is 90,000 throwaway objects for a
   * tap that only reorders the ones already there. The wrappers depend on the
   * catalog, the order does not change the catalog, so they are kept apart.
   *
   * `sortItems` copies before sorting, so the array handed over is never
   * mutated and can safely be reused across sorts.
   */
  const wrapped = useMemo<LibraryItem[]>(() => {
    switch (type) {
      case 'playlists':
        return playlists.map(p => ({ kind: 'playlist' as const, data: p }))
      case 'albums':
        return albums.map(a => ({ kind: 'album' as const, data: a }))
      case 'artists':
        return artists.map(a => ({ kind: 'artist' as const, data: a }))
      case 'tracks':
        return tracks.map(tr => ({ kind: 'track' as const, data: tr }))
      case 'downloaded':
        return downloaded
      default:
        return [
          ...playlists.map(p => ({ kind: 'playlist' as const, data: p })),
          ...albums.map(a => ({ kind: 'album' as const, data: a })),
          ...artists.map(a => ({ kind: 'artist' as const, data: a })),
        ]
    }
  }, [type, albums, artists, playlists, tracks, downloaded])

  const items = useMemo(
    () => sortItems(wrapped, sortOrder, statsForSort, ratingsForSort),
    [wrapped, sortOrder, statsForSort, ratingsForSort]
  )

  return { items, isLoading }
}
