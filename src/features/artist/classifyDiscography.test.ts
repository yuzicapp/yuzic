import { classifyDiscography } from './classifyDiscography'
import type { Album } from '@/domain/entities/Album'
import type { LocalId } from '@/domain/identity/LocalId'

const artistRef = {
  localId: 'local:artist:srv:server1:a1' as LocalId,
  nativeId: 'a1',
  name: 'Artist',
  cover: { kind: 'none' as const },
  externalIds: {},
}

const local = (id: string, year: number, title = `Album ${id}`): Album => ({
  localId: `local:album:srv:server1:${id}` as LocalId,
  nativeId: id,
  provenance: { origin: 'server', serverId: 'server1' },
  externalIds: {},
  title,
  cover: { kind: 'none' },
  artist: artistRef,
  year,
  releaseType: 'album',
  genres: [],
  songIds: [],
})

const external = (id: string, year: number, title = `Ext ${id}`): Album => ({
  localId: `local:album:ext:deezer:${id}` as LocalId,
  nativeId: id,
  provenance: { origin: 'integration', providerId: 'deezer' },
  externalIds: {},
  title,
  cover: { kind: 'none' },
  artist: artistRef,
  year,
  releaseType: 'album',
  genres: [],
  songIds: [],
})

const catalog = {
  albums: new Map<LocalId, Album>(),
  songIdsByAlbum: new Map<LocalId, LocalId[]>(),
}

describe('classifyDiscography', () => {
  it('shows server albums for an artist with no synced releases (#349)', () => {
    const older = local('older', 2001)
    const newer = local('newer', 2020)
    const result = classifyDiscography([], catalog, null, [older, newer])

    expect(result.serverAlbums).toEqual([newer, older])
    expect(result.ownedAlbums).toEqual([])
    expect(result.unownedAlbums).toEqual([])
  })

  it('shows a server id once, keeps distinct editions and suppresses matching external previews', () => {
    const synced = local('1', 1999, 'Same Title')
    const edition = local('2', 2026, 'Same Title')
    const extra = local('3', 2010, 'Also on the server')
    const preview = external('ext-3', 2010, extra.title)
    const missing = external('ext-4', 2025, 'Only a preview')
    const result = classifyDiscography(
      [synced], catalog, { albums: [preview, missing], singles: [] },
      [{ ...synced, title: 'Old Title' }, edition, extra, extra]
    )

    expect(result.ownedAlbums).toEqual([synced])
    expect(result.serverAlbums).toEqual([edition, extra])
    expect(result.unownedAlbums).toEqual([missing])
  })

  it('splits owned albums from owned singles by track count', () => {
    const album = local('1', 2020)
    const single = local('2', 2021, 'Single 2')
    const songIdsByAlbum = new Map([
      [album.localId, Array<LocalId>(10)],
      [single.localId, Array<LocalId>(2)],
    ])

    const result = classifyDiscography([album, single], { ...catalog, songIdsByAlbum }, null)

    expect(result.ownedAlbums.map(a => a.localId)).toEqual([album.localId])
    expect(result.ownedSingles.map(a => a.localId)).toEqual([single.localId])
  })

  it('sorts each bucket newest release first', () => {
    const older = local('1', 2010)
    const newer = local('2', 2020)
    const result = classifyDiscography([newer, older], catalog, null)

    expect(result.ownedAlbums.map(a => a.localId)).toEqual([newer.localId, older.localId])
  })

  it('keeps an external release matched to an owned album out of unowned', () => {
    const owned = local('1', 2020, 'Same Title')
    const matching = external('ext-1', 2020, 'Same Title')

    const result = classifyDiscography([owned], catalog, { albums: [matching], singles: [] })

    expect(result.unownedAlbums).toHaveLength(0)
  })

  it('surfaces an external release with no local match as unowned', () => {
    const owned = local('1', 2020, 'Owned Title')
    const missing = external('ext-1', 2019, 'Missing Title')

    const result = classifyDiscography([owned], catalog, { albums: [missing], singles: [] })

    expect(result.unownedAlbums.map(a => a.localId)).toEqual([missing.localId])
  })

  it('returns empty unowned buckets when there is no external discography', () => {
    const result = classifyDiscography([], catalog, null)

    expect(result.serverAlbums).toEqual([])
    expect(result.unownedAlbums).toEqual([])
    expect(result.unownedSingles).toEqual([])
  })
})
