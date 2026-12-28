import React from 'react';
import { fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { createNavidromeAdapter } from '@/providers/server/navidrome';
import { mapSong } from '@/providers/server/navidrome/mapSong';
import type { ProviderAuth, Server } from '@/providers/contracts/Server';
import { QueryKeys } from '@/state/query/queryKeys';
import type { Album } from '@/domain/entities/Album';
import type { LibraryItem } from '@/features/library/librarySort';
import { buildCatalogStore } from '@/features/library/catalogStore';
import { useArtistScreenModel } from './useArtistScreenModel';
import { useArtist } from './useArtist';
import ArtistContent from './components/Content';
import ArtistMetaRow from './components/Header/ArtistMetaRow';
import ArtistReleasesScreen from './ArtistReleasesScreen';

const mockPush = jest.fn();
let mockParams = { id: 'artist-1' };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: mockPush }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('@/features/theme/useTheme', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('@/features/theme/useRadius', () => ({ useRadius: () => ({}) }));
jest.mock('@/features/theme/useScrollClearance', () => ({ useScrollClearance: () => 0 }));
jest.mock('@/components/DetailHeader', () => ({
  DetailScreen: ({ children }: { children: (props: object) => React.ReactNode }) => children({}),
  DetailHeaderBar: () => null,
}));
jest.mock('./components/Header', () => ({
  __esModule: true, default: () => null, ArtistHeaderBar: () => null,
}));
jest.mock('./components/Content/MostPlayedSection', () => () => null);
jest.mock('./components/Content/TopSongsSection', () => () => null);
jest.mock('./components/Content/PopularTracksSection', () => () => null);
jest.mock('./components/Content/LocalPopularTracksSection', () => () => null);
jest.mock('./components/Content/SimilarArtistsSection', () => ({ LocalSimilarArtistsSection: () => null }));
jest.mock('./components/Content/ArtistBio', () => () => null);
jest.mock('@shopify/flash-list', () => {
  const { View } = require('react-native');
  return {
    FlashList: ({ data, renderItem }: { data: { id: string }[]; renderItem: (row: { item: unknown }) => React.ReactNode }) =>
      data.map(item => <View key={item.id}>{renderItem({ item })}</View>),
  };
});
jest.mock('@/components/rows/AlbumRow', () => {
  const { Text } = require('react-native');
  return function Row({ album, onPress }: { album: Album; onPress: () => void }) {
    return <Text onPress={onPress}>{album.title}</Text>;
  };
});
const mockList = jest.fn<null, [{ items: LibraryItem[] }]>(() => null);
jest.mock('@/features/library/LibraryList', () => (props: { items: LibraryItem[] }) => mockList(props));

const emptyCatalog = buildCatalogStore({ albums: [], artists: [], playlists: [], songs: [] });
let mockCatalog = emptyCatalog;
const server: Server = {
  id: 'srv', type: 'navidrome', serverUrl: 'https://music.example',
  username: 'test', auth: { password: 'test' }, isAuthenticated: true,
};
let mockServer = server;
let mockApi = createNavidromeAdapter(mockServer);
let mockConnected = true;
const mockFetch = jest.fn();
jest.mock('@/features/mtls/serverFetch', () => ({ serverFetch: (url: string) => mockFetch(url) }));
jest.mock('@/providers/registry/useApi', () => ({ useApi: () => mockApi }));
jest.mock('react-redux', () => ({ useSelector: () => mockServer }));
jest.mock('@react-native-community/netinfo', () => ({ useNetInfo: () => ({ isConnected: mockConnected }) }));
jest.mock('@/features/library/useCatalogStore', () => ({ useCatalogStore: () => mockCatalog }));
jest.mock('./useArtistDetails', () => ({ useArtistDetails: () => null }));
jest.mock('./useArtistExternalDiscography', () => ({ useArtistExternalDiscography: () => ({}) }));
jest.mock('@/features/sources/registry', () => ({ useExternalArtistLookup: () => ({}) }));
jest.mock('@/features/sources/useMatchedNavigation', () => ({ useMatchedNavigation: () => ({}) }));

function ArtistPage() {
  const model = useArtistScreenModel(mockParams);
  return <>
    <ArtistMetaRow isLocal={model.isLocal} counts={model.counts} />
    <ArtistContent model={model} />
  </>;
}

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockParams = { id: 'artist-1' };
  mockCatalog = emptyCatalog;
  mockServer = server;
  mockApi = createNavidromeAdapter(mockServer);
  mockConnected = true;
  mockFetch.mockReset();
});

afterEach(() => client.clear());

function respondWithAlbums(album: { id: string; name: string; artistId?: string; year?: number }[]) {
  mockFetch.mockImplementation(async (url: string) => ({
    ok: true, status: 200,
    json: async () => ({ 'subsonic-response': url.includes('getArtist.view')
      ? { artist: { id: 'artist-1', name: 'Artist', album } }
      : {} }),
  }));
}

it('opens server albums and the complete list for an artist outside the synced catalog (#349)', async () => {
  respondWithAlbums(Array.from({ length: 52 }, (_, i) => ({ id: `remote:${i}`, name: `Release ${i}`, year: 1960 + i })));
  // An earlier app version could have persisted the artist without its releases.
  client.setQueryData(['artist', 'srv', 'artist-1'], { nativeId: 'artist-1', name: 'Artist' });
  const view = await render(<ArtistPage />, { wrapper });

  await view.findByText('Albums on this server');
  expect(view.getByText('52 albums')).toBeTruthy();
  expect(view.getAllByText(/^Release /)).toHaveLength(3);
  await fireEvent.press(view.getByText('Release 51'));
  expect(mockPush).toHaveBeenCalledWith('albumView', { id: 'remote:51' });

  await fireEvent.press(view.getByText('49 more'));
  expect(mockPush).toHaveBeenLastCalledWith('artistReleasesView', expect.objectContaining({ id: 'artist-1' }));
  mockParams = mockPush.mock.calls.at(-1)[1];
  await view.rerender(<ArtistReleasesScreen />);
  const [{ items }] = mockList.mock.calls.at(-1)!;
  expect(items).toHaveLength(52);
  expect(items.at(-1)).toMatchObject({ kind: 'album', data: { nativeId: 'remote:0', provenance: { origin: 'server' } } });
  expect(mockCatalog.albums.size).toBe(0);

  // After a sync the new library copy takes over, even with the same cached detail.
  const newest = items[0];
  if (newest.kind !== 'album') throw new Error('Expected an album');
  mockCatalog = buildCatalogStore({ ...mockCatalog.catalog, albums: [{ ...newest.data, title: 'Synced copy' }] });
  await view.rerender(<ArtistPage />);
  expect(view.getByText('52 albums')).toBeTruthy();
  expect(view.getByText('Synced copy')).toBeTruthy();
  expect(view.queryByText('Release 51')).toBeNull();
  expect(view.getByText('48 more')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
  await view.unmount();
});

it.each<ProviderAuth>([{ musicFolderIds: ['1'] }, { musicFolderId: '1' }])(
  'drops unscoped albums and their IDs after selecting folders with %j',
  async selection => {
    respondWithAlbums([{ id: 'kids', name: 'Excluded' }]);
    const { result, rerender, unmount } = await renderHook(() => useArtist('artist-1'), { wrapper });
    await waitFor(() => expect(result.current.serverAlbums).toHaveLength(1));

    mockServer = { ...server, auth: { ...server.auth, ...selection } };
    mockApi = createNavidromeAdapter(mockServer);
    await rerender(undefined);
    expect(result.current.serverAlbums).toBeUndefined();
    await waitFor(() => expect(result.current.artist?.albumIds).toEqual([]));
    expect(result.current.serverAlbums).toBeUndefined();

    mockServer = server;
    mockApi = createNavidromeAdapter(mockServer);
    await rerender(undefined);
    expect(result.current.serverAlbums).toHaveLength(1);
    await unmount();
  }
);

it('shows a synced collaboration under library releases and keeps the song count', async () => {
  respondWithAlbums([{ id: 'collab', name: 'Server title', artistId: 'other' }]);
  const { artist, albums } = await mockApi.artists.get('artist-1');
  const synced = { ...albums![0], title: 'Synced title' };
  const song = mapSong({ id: 'song', albumId: 'collab', artistId: 'artist-1' }, { provenance: artist.provenance });
  mockCatalog = buildCatalogStore({ ...emptyCatalog.catalog, albums: [synced], artists: [artist], songs: [song] });
  const { result, unmount } = await renderHook(() => useArtistScreenModel(mockParams), { wrapper });
  await waitFor(() => expect(result.current.discography.ownedSingles).toEqual([synced]));
  expect(result.current.discography.serverAlbums).toEqual([]);
  expect(result.current.counts).toEqual({ albums: 1, songs: 1 });
  expect(mockCatalog.albumIdsByArtist.has(artist.localId)).toBe(false);
  await unmount();
});

it('only offers server albums with cached detail while offline and restores the rest on reconnect', async () => {
  respondWithAlbums([{ id: 'cached', name: 'Cached' }, { id: 'new', name: 'Unopened' }]);
  const detail = await mockApi.artists.get('artist-1');
  client.setQueryData([QueryKeys.Artist, 'srv', 'artist-1'], detail);
  client.setQueryData([QueryKeys.Album, 'srv', 'cached'], { album: detail.albums![0], songs: [] });
  mockConnected = false;
  mockFetch.mockClear();
  const { result, rerender, unmount } = await renderHook(() => useArtistScreenModel(mockParams), { wrapper });
  expect(result.current.discography.serverAlbums.map(a => a.nativeId)).toEqual(['cached']);
  expect(result.current.counts.albums).toBe(1);
  mockConnected = true;
  await rerender(undefined);
  expect(result.current.counts.albums).toBe(2);
  expect(mockFetch).not.toHaveBeenCalled();
  await unmount();
});
