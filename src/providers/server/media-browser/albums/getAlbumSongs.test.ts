import { getAlbumSongs } from './getAlbumSongs';
import { MediaBrowserClient } from '../client';
import { JELLYFIN_BRAND } from '../brand';
import type { Album } from '@/domain/entities/Album';

function makeClient(request: jest.Mock): MediaBrowserClient {
  return {
    request,
    requestText: jest.fn(),
    serverUrl: 'https://server.example',
    serverId: 'server-1',
    token: 'tok',
    userId: 'user-1',
    parentId: undefined,
    buildStreamUrl: jest.fn(),
    brand: JELLYFIN_BRAND,
  } as unknown as MediaBrowserClient;
}

const album = { nativeId: 'album-1', title: 'Album One', cover: undefined } as unknown as Album;

describe('getAlbumSongs', () => {
  // The server does the ordering and the album screen shows it as given.
  // Sorting on `IndexNumber` alone (the track number) interleaved the discs
  // of a multi-disc album: 1-1, 2-1, 1-2, 2-2 (#337).
  it('asks the server to sort by disc, then track', async () => {
    const request = jest.fn(async (_path: string) => ({ Items: [] }));
    await getAlbumSongs(makeClient(request as unknown as jest.Mock), album);

    const url = new URL(String(request.mock.calls[0][0]), 'https://server.example');
    expect(url.searchParams.get('SortBy')).toBe('ParentIndexNumber,IndexNumber,SortName');
  });
});
