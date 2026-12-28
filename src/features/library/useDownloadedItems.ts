import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSelector } from 'react-redux'

import type { AlbumDetail } from '@/domain/entities/Detail'
import { parseLocalId } from '@/domain/identity/LocalId'
import { useDownloadState } from '@/features/offline/DownloadContext'
import { getDownloadedTrackServerId } from '@/features/offline/downloadProvider'
import { selectedLibraryIds } from '@/providers/registry/serverConnections'
import { QueryKeys } from '@/state/query/queryKeys'
import { selectActiveServer } from '@/state/redux/selectors/serversSelectors'
import { songsByTrackIds, type CatalogStore } from './catalogStore'
import type { LibraryItem } from './librarySort'

/** Shared by the Downloaded list and its count and covers on the Library tab. */
export function useDownloadedItems(catalog: CatalogStore, enabled = true): LibraryItem[] {
  const server = useSelector(selectActiveServer)
  const serverId = server?.id
  const allLibraries = !!server && selectedLibraryIds(server).length === 0
  const client = useQueryClient()
  const { getAllDownloadedCollections, downloadedTracks } = useDownloadState()
  const collections = getAllDownloadedCollections()

  return useMemo(() => {
    if (!enabled || !serverId) return []
    const items: LibraryItem[] = []
    const saved = new Map<string, string>()
    for (const track of downloadedTracks) {
      if (getDownloadedTrackServerId(track) === serverId) saved.set(track.trackId, track.albumId)
    }
    if (!saved.size) return []

    // Cached details include albums from deselected folders. Only the
    // synced catalog can confirm membership in a specific selection.
    const cachedAlbum = (id: string) => allLibraries
      ? client.getQueryData<AlbumDetail>([QueryKeys.Album, serverId, id])
      : undefined
    const inCollections = new Set<string>()
    for (const collection of collections) {
      // Collection ids are server-native. The track ids identify which
      // server's copy was actually saved, even when two reuse an album id.
      if (!collection.trackIds.some(id => saved.has(id))) continue
      const { id } = collection
      if (collection.type === 'album') {
        const album = catalog.albumByNativeId.get(id) ?? cachedAlbum(id)?.album
        if (!album) continue
        items.push({ kind: 'album', data: album })
      } else {
        const playlist = catalog.playlistByNativeId.get(id)
        if (!playlist) continue
        items.push({ kind: 'playlist', data: playlist })
      }
      for (const trackId of collection.trackIds) inCollections.add(trackId)
    }

    for (const trackId of inCollections) saved.delete(trackId)
    for (const song of songsByTrackIds(catalog, [...saved.keys()])) {
      items.push({ kind: 'track', data: song })
      saved.delete(song.localId)
    }

    // The remaining tracks were saved individually outside the catalog.
    // Read each album once and include only the songs saved on this device.
    if (!allLibraries || !saved.size) return items
    for (const albumId of new Set(saved.values())) {
      const parsed = parseLocalId(albumId)
      if (parsed?.kind !== 'album') continue
      const detail = cachedAlbum(parsed.nativeId)
      if (detail?.album.localId !== albumId) continue
      for (const song of detail.songs) {
        if (saved.delete(song.localId)) items.push({ kind: 'track', data: song })
      }
    }
    return items
  }, [enabled, serverId, allLibraries, downloadedTracks, collections, catalog, client])
}
