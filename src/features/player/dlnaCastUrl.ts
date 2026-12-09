import { parseLocalId } from '@/domain/identity/LocalId';
import { getMediaItemUrl } from '@/features/playback/playableMedia';
import type { MediaItem } from '@/features/player/mediaItem';

type CastUrl = { ok: true; url: string } | { ok: false; reason: string };

export interface CastUrlDeps {
  /** The server whose credentials the rebuilt URL would carry. */
  activeServerId: string | undefined;
  /** Builds a fresh stream URL for one of the active server's songs ('' when it cannot). */
  streamUrlFor(nativeId: string): string;
  /** Whether the server authenticates this URL by request header rather than in the URL. */
  needsHeaders(url: string): boolean;
}

export const CAST_NEEDS_AUTH = 'This server needs authentication that casting cannot send';
export const CAST_LOCAL_ONLY = 'This track is only on this device and cannot be cast';

const isRemote = (url: string) => /^https?:\/\//i.test(url);

/**
 * The URL a DLNA renderer should fetch for the item the phone is playing.
 *
 * The phone's own URL is only good for the phone. A downloaded track plays
 * from a `file://` path (or a bare app-sandbox path) that exists on this
 * device alone; handed to a renderer, it fails to open there and the cast is
 * silent with nothing on screen explaining why. So a local copy is never sent:
 * the track is cast as a fresh stream from the server it came from, built from
 * the identity the media id carries. A track that has no such server to stream
 * from, or whose server authenticates by header (which a bare DLNA URL cannot
 * carry), fails with a reason instead of being cast as something that cannot
 * play.
 */
export function dlnaCastUrl(item: MediaItem | null, deps: CastUrlDeps): CastUrl {
  if (!item) return { ok: false, reason: 'No active track to cast' };
  const playing = getMediaItemUrl(item).trim();
  if (isRemote(playing)) {
    const headers = item.headers && Object.keys(item.headers).length > 0;
    return headers ? { ok: false, reason: CAST_NEEDS_AUTH } : { ok: true, url: playing };
  }
  if (!playing) return { ok: false, reason: 'No active track to cast' };

  const parsed = item.mediaId ? parseLocalId(item.mediaId) : null;
  if (
    !parsed ||
    parsed.kind !== 'song' ||
    parsed.provenance.origin !== 'server' ||
    !deps.activeServerId ||
    parsed.provenance.serverId !== deps.activeServerId
  ) {
    return { ok: false, reason: CAST_LOCAL_ONLY };
  }
  const url = deps.streamUrlFor(parsed.nativeId).trim();
  if (!isRemote(url)) return { ok: false, reason: CAST_LOCAL_ONLY };
  if (deps.needsHeaders(url)) return { ok: false, reason: CAST_NEEDS_AUTH };
  return { ok: true, url };
}
