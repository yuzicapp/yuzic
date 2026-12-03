import type { Album } from "@/domain/entities/Album";
import type { Song } from "@/domain/entities/Song";
import { requireProvenance, type MediaBrowserClient } from "../client";
import { mapSong } from "../mapSong";
import { MediaBrowserItemsResponse } from "../types";

type GetAlbumSongsResult = Song[];

export async function getAlbumSongs(
  client: MediaBrowserClient,
  album: Album
): Promise<GetAlbumSongsResult> {
  // Disc first, then track. `IndexNumber` alone is the track number, so a
  // multi-disc album came back interleaved: 1-1, 2-1, 1-2, 2-2 (#337).
  const path =
    `/Items` +
    `?ParentId=${encodeURIComponent(album.nativeId)}` +
    `&IncludeItemTypes=Audio` +
    `&Recursive=true` +
    `&SortBy=ParentIndexNumber,IndexNumber,SortName` +
    `&Fields=RunTimeTicks,ArtistItems,MediaSources,Genres,PremiereDate,DateCreated`;
  const raw = await client.request<MediaBrowserItemsResponse>(path);
  const items = raw?.Items ?? [];
  const provenance = requireProvenance(client);

  return items.map((s) =>
    mapSong(s, {
      provenance,
      brand: client.brand,
      cover: album.cover,
      albumTitle: album.title,
      albumId: album.nativeId,
    })
  );
}
