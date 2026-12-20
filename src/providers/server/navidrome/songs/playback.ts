import { PODCAST_EPISODE_ID_PREFIX } from '@/features/podcasts/buildPodcastSong';
import type { NavidromeClient } from '../client';
import { nowPlaying, scrobble } from './scrobble';

export function createPlaybackReporter(client: NavidromeClient) {
  // A slow pause arriving after a resume would leave the server showing paused.
  // Order presence updates per client, even when the previous request failed.
  let pending = Promise.resolve();
  function send(update: () => Promise<void>) {
    const result = pending.then(update);
    pending = result.catch(() => {});
    return result;
  }

  function report(songId: string, positionMs: number, state: 'playing' | 'paused' | 'stopped') {
    return send(async () => {
      if (songId.startsWith(PODCAST_EPISODE_ID_PREFIX)) return;
      if (!(await client.openSubsonicExtensions()).has('playbackReport')) return;

      await client.request('reportPlayback.view', {
        mediaId: songId,
        mediaType: 'song',
        positionMs: Math.max(0, Math.floor(positionMs)),
        state,
        // Only scrobble.view counts listens, including ones replayed from offline.
        ignoreScrobble: 'true',
      });
    });
  }

  return {
    scrobble: (songId: string, timestamp: number) => scrobble(client, songId, timestamp),
    reportNowPlaying: (songId: string) => send(() => nowPlaying(client, songId)),
    reportPlaybackProgress: (songId: string, positionMs: number, paused: boolean) =>
      report(songId, positionMs, paused ? 'paused' : 'playing'),
    reportPlaybackStop: (songId: string, positionMs: number) => report(songId, positionMs, 'stopped'),
  };
}
