import React from 'react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react-native'

import { serverProvenance } from '@/domain/identity/Provenance'
import { useAlbum } from '@/features/album/useAlbum'
import { mapAlbum } from '@/providers/server/navidrome/mapAlbum'
import { mapPlaylist } from '@/providers/server/navidrome/mapPlaylist'
import { mapSong } from '@/providers/server/navidrome/mapSong'
import { QueryKeys } from '@/state/query/queryKeys'
import listening from '@/state/redux/slices/listeningSlice'
import ratings from '@/state/redux/slices/ratingsSlice'
import servers, { addServer, setActiveServer, updateServer } from '@/state/redux/slices/serversSlice'
import stats from '@/state/redux/slices/statsSlice'
import wants from '@/state/redux/slices/wantsSlice'
import { useLibraryItems } from './useLibraryItems'
import { useLibrarySummary } from './useLibrarySummary'

jest.mock('@react-native-community/netinfo', () => ({ useNetInfo: () => ({ isConnected: false }) }))
jest.mock('@/providers/registry/useApi', () => ({ useApi: () => ({ playlists: { list: jest.fn() } }) }))
jest.mock('@/features/offline/DownloadContext', () => ({ useDownloadState: () => mockDownloads }))

const provenance = serverProvenance('srv')
const album = mapAlbum({ id: 'extra', name: 'Extra', coverArt: 'art' }, { provenance })
const playlist = mapPlaylist({ id: 'mix', name: 'Mix' }, { provenance })
const song = mapSong({ id: 'song', title: 'First', albumId: album.nativeId }, { provenance })
const member = mapSong({ id: 'member', title: 'Playlist track' }, { provenance })
const loose = mapSong({ id: 'loose', title: 'Loose' }, { provenance })
const collections = [
  { type: 'album', id: 'extra', trackIds: [song.localId] },
  { type: 'playlist', id: 'mix', trackIds: [member.localId] },
]
const mockDownloads = {
  downloadedTracks: [song, member, loose].map(t => ({ serverId: 'srv', trackId: t.localId, albumId: t.album.localId })),
  getAllDownloadedCollections: jest.fn(),
}

async function renderDownloads({ savedCollections = collections, albumSongs = [song] } = {}) {
  mockDownloads.getAllDownloadedCollections.mockReturnValue(savedCollections)
  const store = configureStore({ reducer: { servers, stats, listening, wants, ratings } })
  for (const id of ['srv', 'other']) {
    store.dispatch(addServer({ id, type: 'navidrome', serverUrl: 'https://music.example', username: 'user', isAuthenticated: true }))
  }
  store.dispatch(setActiveServer('srv'))
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
  client.setQueryData([QueryKeys.Album, 'srv', 'extra'], { album, songs: albumSongs })
  client.setQueryData([QueryKeys.Playlists, 'srv'], [playlist])
  client.setQueryData([QueryKeys.Tracks, 'srv'], [member, loose])
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    <Provider store={store}><QueryClientProvider client={client}>{children}</QueryClientProvider></Provider>
  const { result, unmount } = await renderHook(() => ({
    items: useLibraryItems('downloaded', 'title').items,
    summary: useLibrarySummary(),
    detail: useAlbum('extra'),
  }), { wrapper })
  return { result, unmount, store, client }
}

it('lists and opens a downloaded server album offline, then prefers the synced copy (#349)', async () => {
  const { result, unmount, store, client } = await renderDownloads()
  expect(result.current.items.map(item => item.data)).toEqual([album, loose, playlist])
  expect(result.current.summary.downloaded).toEqual({ count: 3, covers: [album.cover] })
  expect(result.current.summary.albums.count).toBe(0)
  expect(result.current.detail.songs).toEqual([song])

  const synced = { ...album, title: 'After sync' }
  client.setQueryData([QueryKeys.Albums, 'srv'], [synced])
  await waitFor(() => expect(result.current.items.map(item => item.data)).toEqual([synced, loose, playlist]))

  // A different server can have the very same native album id.
  const other = mapAlbum({ id: 'extra', name: 'Other' }, { provenance: serverProvenance('other') })
  client.setQueryData([QueryKeys.Album, 'other', 'extra'], { album: other, songs: [] })
  await act(async () => { store.dispatch(setActiveServer('other')) })
  expect(result.current.items).toEqual([])
  expect(result.current.summary.downloaded.count).toBe(0)
  await unmount()
  client.clear()
})

it('hides cached downloads outside the selected folders from the list, count and covers', async () => {
  const { result, unmount, store, client } = await renderDownloads()
  const selectFolders = (musicFolderIds: string[]) => act(async () => {
    store.dispatch(updateServer({ id: 'srv', patch: { auth: { musicFolderIds } } }))
  })

  expect(result.current.summary.downloaded).toEqual({ count: 3, covers: [album.cover] })
  await selectFolders(['1'])
  expect(result.current.items.map(item => item.data)).toEqual([loose, playlist])
  expect(result.current.summary.downloaded).toEqual({ count: 2, covers: [] })
  await selectFolders([])
  expect(result.current.items.map(item => item.data)).toEqual([album, loose, playlist])
  expect(result.current.summary.downloaded).toEqual({ count: 3, covers: [album.cover] })
  await unmount()
  client.clear()
})

it('shows only the individually saved track from a cached album while all folders are selected', async () => {
  const unsaved = mapSong({ id: 'unsaved', title: 'Second', albumId: album.nativeId }, { provenance })
  const { result, unmount, store, client } = await renderDownloads({
    savedCollections: collections.filter(c => c.type !== 'album'),
    albumSongs: [song, unsaved],
  })
  expect(result.current.items.map(item => item.data)).toEqual([song, loose, playlist])
  expect(result.current.summary.downloaded.count).toBe(3)
  await act(async () => {
    store.dispatch(updateServer({ id: 'srv', patch: { auth: { musicFolderId: '1' } } }))
  })
  expect(result.current.items.map(item => item.data)).toEqual([loose, playlist])
  expect(result.current.summary.downloaded.count).toBe(2)
  await unmount()
  client.clear()
})
