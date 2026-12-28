import { getArtist, getArtistDetail, plainBiography } from './getArtist';
import type { NavidromeClient } from '../client';
import { serverProvenance } from '@/domain/identity/Provenance';

const provenance = serverProvenance('srv-1');

function clientAnswering(responses: Record<string, unknown | Error>) {
  const request = jest.fn(async (view: string) => {
    const answer = responses[view];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { client: { request } as unknown as NavidromeClient, request };
}

const artistResponse = { 'subsonic-response': { artist: { id: 'ar-1', name: 'Bibio', coverArt: 'ar-1' } } };

describe('Navidrome artist releases', () => {
  it('keeps playable albums from the artist response without fetching each album (#349)', async () => {
    const { client, request } = clientAnswering({
      'getArtist.view': { 'subsonic-response': { artist: {
        id: 'ar-1', name: 'Bibio', coverArt: 'ar-1',
        album: [
          { id: 'remote:1', name: 'Silver Wilkinson', year: 2013, coverArt: 'cover-1', songCount: 11 },
          { id: 'remote:2', name: 'Ambivalence Avenue', artist: 'Bibio', artistId: 'ar-1' },
          { name: 'No playable id' },
        ],
      } } },
      'getArtistInfo2.view': new Error('no biography'),
    });

    const detail = await getArtistDetail(client, 'ar-1', provenance);

    expect(detail?.albums).toMatchObject([
      {
        nativeId: 'remote:1', localId: 'local:album:srv:srv-1:remote:1', provenance,
        title: 'Silver Wilkinson', year: 2013, songCount: 11, cover: { kind: 'navidrome', coverArtId: 'cover-1' },
        artist: { nativeId: 'ar-1', name: 'Bibio', cover: { kind: 'navidrome', coverArtId: 'ar-1' } },
      },
      { nativeId: 'remote:2', title: 'Ambivalence Avenue', provenance },
    ]);
    expect(detail?.artist.albumIds).toEqual(detail?.albums?.map(album => album.localId));
    expect(request.mock.calls.map(([view]) => view)).toEqual(['getArtist.view', 'getArtistInfo2.view']);
  });

  it('accepts a single album object and preserves a different album artist', async () => {
    const { client } = clientAnswering({
      'getArtist.view': { 'subsonic-response': { artist: {
        id: 'ar-1', name: 'Bibio', coverArt: 'ar-1',
        album: { id: 'comp', name: 'Compilation', artistId: 'ar-2', artist: 'Various Artists' },
      } } },
    });
    const detail = await getArtistDetail(client, 'ar-1', provenance);
    expect(detail?.albums?.[0].artist).toMatchObject({
      nativeId: 'ar-2', name: 'Various Artists', cover: { kind: 'none' },
    });
  });
});

describe('Navidrome artist biography', () => {
  it('reads the biography as plain text, without the trailing Last.fm link', () => {
    expect(plainBiography('Stephen Wilkinson, known as <b>Bibio</b>. <a href="https://www.last.fm/music/Bibio">Read more on Last.fm</a>'))
      .toBe('Stephen Wilkinson, known as Bibio.');
    expect(plainBiography('<a href="https://last.fm">Read more on Last.fm</a>')).toBeUndefined();
    expect(plainBiography(undefined)).toBeUndefined();
  });

  it("gives the artist page the server's own biography", async () => {
    const { client } = clientAnswering({
      'getArtist.view': artistResponse,
      'getArtistInfo2.view': { 'subsonic-response': { artistInfo2: { biography: 'An English musician.' } } },
    });

    const detail = await getArtistDetail(client, 'ar-1', provenance);

    expect(detail?.artist.biography).toBe('An English musician.');
    expect(detail?.artist.name).toBe('Bibio');
    expect(detail?.albums).toEqual([]);
  });

  it('still returns the artist when the server has no biography or the info call fails', async () => {
    const { client } = clientAnswering({ 'getArtist.view': artistResponse, 'getArtistInfo2.view': new Error('boom') });

    const detail = await getArtistDetail(client, 'ar-1', provenance);

    expect(detail?.artist.name).toBe('Bibio');
    expect(detail?.artist.biography).toBeUndefined();
  });

  it('asks only for the artist when the caller wants no biography', async () => {
    const { client, request } = clientAnswering({ 'getArtist.view': artistResponse });

    await getArtist(client, 'ar-1', provenance);

    expect(request.mock.calls.map(([view]) => view)).toEqual(['getArtist.view']);
  });
});
