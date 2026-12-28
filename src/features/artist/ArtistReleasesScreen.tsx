import React, { useMemo, useState } from 'react'
import { StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRoute } from '@react-navigation/native'
import { useTranslation } from 'react-i18next'

import { DetailHeaderBar } from '@/components/DetailHeader'
import LibraryList from '@/features/library/LibraryList'
import { useSortLabels } from '@/features/library/useSortLabels'
import { EMPTY_SORT_STATS, sortItems, type LibraryItem, type SortOrder } from '@/features/library/librarySort'
import { useTheme } from '@/features/theme/useTheme'
import { useArtistScreenModel, type ArtistRouteParams } from './useArtistScreenModel'

/**
 * One artist's releases, as a list.
 *
 * The artist screen shows three of each kind and used to grow by five a tap,
 * which is fine for most artists and miserable for a prolific one: forty
 * albums took eight presses before the last of them was on screen. The list
 * every other collection already uses answers that better — it sorts, it
 * switches to a grid, and it scrolls.
 *
 * The caller picks the group so "show more" stays within synced releases,
 * additional server albums or an external catalog.
 */
type ReleaseGroup = 'albums' | 'singles' | 'serverAlbums'
type ReleaseScope = 'owned' | 'external'

type Params = ArtistRouteParams & { group?: ReleaseGroup; scope?: ReleaseScope }

export default function ArtistReleasesScreen() {
  const { params } = useRoute<{ key: string; name: string; params: Params }>()
  const { group = 'albums', scope = 'owned', ...artistParams } = params ?? {}
  const { t } = useTranslation()
  const { colors } = useTheme()
  const sortLabels = useSortLabels()

  // Newest first: a discography is read by era, and the artist screen orders
  // it that way too, so opening the full list should not reshuffle it.
  const [sortOrder, setSortOrder] = useState<SortOrder>('year')

  const model = useArtistScreenModel(artistParams)
  const { ownedAlbums, ownedSingles, serverAlbums, unownedAlbums, unownedSingles } = model.discography

  const releases = useMemo(() => {
    if (group === 'serverAlbums') return serverAlbums
    if (scope === 'external') return group === 'albums' ? unownedAlbums : unownedSingles
    return group === 'albums' ? ownedAlbums : ownedSingles
  }, [group, scope, ownedAlbums, ownedSingles, serverAlbums, unownedAlbums, unownedSingles])

  const items = useMemo<LibraryItem[]>(
    () => sortItems(releases.map(album => ({ kind: 'album' as const, data: album })), sortOrder, EMPTY_SORT_STATS),
    [releases, sortOrder]
  )

  // Keep the section name from the artist page alongside the count.
  const title = model.artist?.name ?? t(`artist.sections.${group}`)
  const subtitle = `${t(`artist.sections.${group}`)} · ${
    group === 'singles'
      ? t('library.count.items', { count: items.length })
      : t('library.count.albums', { count: items.length })
  }`

  return (
    <SafeAreaView
      testID="artist-releases-screen"
      edges={['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <DetailHeaderBar title={title} subtitle={subtitle} />

      <LibraryList
        items={items}
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
        sortLabel={sortLabels[sortOrder]}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
})
