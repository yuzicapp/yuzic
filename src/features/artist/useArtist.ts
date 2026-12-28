import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { QueryKeys } from '@/state/query/queryKeys';
import type { Album } from '@/domain/entities/Album';
import type { Artist } from '@/domain/entities/Artist';
import type { AlbumDetail, ArtistDetail } from '@/domain/entities/Detail';
import { selectedLibraryIds } from '@/providers/registry/serverConnections';
import { useApi } from '@/providers/registry/useApi';
import { selectActiveServer } from '@/state/redux/selectors/serversSelectors';
import { hasValue, useOfflineFirstQuery } from '@/state/query/useOfflineFirstQuery';
import { useCatalogStore } from '@/features/library/useCatalogStore';

type UseArtistResult = {
  artist: Artist | null;
  serverAlbums?: Album[];
  isLoading: boolean;
  error: Error | null;
  /** True when showing persisted-cache data because the server couldn't be asked. */
  degraded: boolean;
};

/**
 * The artist detail can include albums outside the synced catalog. The
 * catalog still supplies the artist on a first visit while offline.
 */
export function useArtist(id: string): UseArtistResult {
  const api = useApi();
  const activeServer = useSelector(selectActiveServer);
  const serverId = activeServer?.id;
  const libraryIds = activeServer ? selectedLibraryIds(activeServer) : [];
  const queryClient = useQueryClient();
  const store = useCatalogStore();

  const fallback = store.artistByNativeId.get(id);
  const query = useOfflineFirstQuery<ArtistDetail | null>({
    // A cached all-folders response must not leak into a narrower selection.
    queryKey: [QueryKeys.Artist, serverId, id, ...libraryIds],
    queryFn: async () => api.artists.get(id),
    enabled: !!serverId && !!id,
    // Share a response with "show more", but let later visits pick up
    // releases that a library sync never refreshes.
    staleTime: 5 * 60 * 1000,
    emptyValue: null,
    hasData: hasValue,
    fallbackValue: fallback && { artist: fallback },
  });

  const albums = query.data?.albums;
  const canFetch = !query.isOffline && !query.serverUnreachable;
  const serverAlbums = useMemo(() => {
    if (canFetch) return albums;
    // Offline, useAlbum can only open a catalog album or a cached detail.
    return albums?.filter(album =>
      store.albums.has(album.localId) ||
      queryClient.getQueryData<AlbumDetail>([QueryKeys.Album, serverId, album.nativeId])?.album
    );
  }, [albums, canFetch, store.albums, queryClient, serverId]);

  return {
    artist: query.data?.artist ?? null,
    serverAlbums,
    isLoading: query.isLoading,
    error: query.error,
    degraded: query.degraded,
  };
}
