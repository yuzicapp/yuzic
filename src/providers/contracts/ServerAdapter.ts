import type { Album } from "@/domain/entities/Album";
import type { Artist } from "@/domain/entities/Artist";
import type { Playlist } from "@/domain/entities/Playlist";
import type { Song } from "@/domain/entities/Song";
import type { AlbumDetail, ArtistDetail, PlaylistDetail } from "@/domain/entities/Detail";
import type { CoverSource } from "@/domain/entities/Cover";
import type { SongsApi } from "@/providers/contracts/SongsApi";

export type Library = {
  id: string;
  name: string;
};

export interface TracksApi {
  list(): Promise<Song[]>;
  get(id: string): Promise<Song | null>;
}

export interface SimilarApi {
  getSimilarSongs(songId: string): Promise<Song[]>;
  /**
   * Similar artists from the server's own metadata graph — Navidrome pulls
   * these from Last.fm server-side (getArtistInfo2), Jellyfin/Emby from
   * their tag graph (/Items/{id}/Similar). Distinct from the app's
   * Deezer/Last.fm/AudioMuse sources: users on a server without those
   * integrations still get similar-artists. These are full domain artists
   * carrying the server's own provenance — the caller relates them to library
   * records through matching rather than through a second, thinner type.
   */
  getSimilarArtists?(artistId: string, limit?: number): Promise<Artist[]>;
  getSimilarAlbums?(albumId: string, limit?: number): Promise<Album[]>;
}

export interface ApiAdapter {
  auth: AuthApi;
  albums: AlbumsApi;
  artists: ArtistsApi;
  genres: GenresApi;
  playlists: PlaylistsApi;
  starred: StarredApi;
  songs: SongsApi;
  tracks: TracksApi;
  similar: SimilarApi;
  lyrics: LyricsApi;
  search: SearchApi;
  /**
   * User-managed internet radio stations. Only implemented for servers that
   * expose it (Subsonic/Navidrome); UI checks presence rather than provider
   * name so a future adapter can opt in without touching the caller.
   */
  radio?: RadioApi;
  /** Public shareable URLs for albums/playlists/tracks (Subsonic shares). */
  shares?: SharesApi;
  /** Five-star ratings, where the server keeps them natively. */
  ratings?: RatingsApi;
  /** Per-track resume positions — audiobooks, podcasts, long mixes. */
  bookmarks?: BookmarksApi;
  /** Server-persisted play queue for cross-device continuity. */
  queue?: QueueApi;
  /** Home-shelf discovery reads (random songs / who else is listening). */
  discovery?: DiscoveryApi;
  /** Podcast channels + episodes managed by the server. */
  podcasts?: PodcastsApi;
  /**
   * Playback on the machine running the server rather than on this device.
   * Present only where the server exposes it — and even then the *user* may
   * not be allowed to drive it, so callers probe `status()` before offering
   * it rather than trusting presence alone.
   */
  jukebox?: JukeboxApi;
  /**
   * The signed-in user's own profile picture. Optional because not every
   * server has one to give; callers fall back to the initial-in-a-disc that
   * the app drew before this existed.
   */
  user?: UserApi;
}

/**
 * The account behind the current session.
 *
 * Only the avatar for now. It is a *URL builder* rather than a fetch, because
 * the image is drawn by the same `<Image>` pipeline as cover art — the caller
 * wants something to put in a `source`, not bytes to hold in JS.
 */
interface UserApi {
  /**
   * Where to fetch the signed-in user's avatar, or null when this server
   * cannot supply one.
   *
   * Carries auth in the URL for the same reason cover art does: the image
   * loader issues the request itself and does not go through the client.
   */
  avatarUrl(): string | null;
}

export type JukeboxState = {
  /** Index into the jukebox's own playlist, not the app's queue. */
  currentIndex: number;
  playing: boolean;
  /** 0.0–1.0. */
  gain: number;
  /** Seconds into the current track. Servers that omit it report 0. */
  positionSeconds: number;
};

/**
 * Server-side playback. Every call returns the resulting state, so a caller
 * that drives the jukebox never has to follow a command with a read.
 */
interface JukeboxApi {
  /** Throws when the server has the feature but this user may not use it. */
  status(): Promise<JukeboxState>;
  setPlaylist(songIds: string[]): Promise<JukeboxState>;
  start(): Promise<JukeboxState>;
  stop(): Promise<JukeboxState>;
  /** Jump to `index` in the jukebox playlist, optionally `offsetSeconds` in. */
  skip(index: number, offsetSeconds?: number): Promise<JukeboxState>;
  clear(): Promise<JukeboxState>;
  setGain(gain: number): Promise<JukeboxState>;
}

type PodcastEpisodeStatus = 'new' | 'downloading' | 'completed' | 'skipped' | 'error';

export type PodcastEpisode = {
  id: string;
  streamId: string | null;
  channelId: string;
  title: string;
  description?: string;
  publishDate?: string;
  status: PodcastEpisodeStatus;
  /** Present only when the episode is downloaded and playable — the app
   * routes playback through buildStreamUrl(playableStreamId). */
  playableStreamId: string | null;
  durationSeconds?: number;
  cover: CoverSource;
};

export type PodcastChannel = {
  id: string;
  url: string;
  title: string;
  description?: string;
  /** Built by the server that owns the feed, so screens never assemble one. */
  cover: CoverSource;
  status: string;
  errorMessage?: string;
  episodes: PodcastEpisode[];
};

interface PodcastsApi {
  list(includeEpisodes?: boolean): Promise<PodcastChannel[]>;
  newestEpisodes(count?: number): Promise<PodcastEpisode[]>;
  subscribe(rssUrl: string): Promise<void>;
  unsubscribe(channelId: string): Promise<void>;
  deleteEpisode(episodeId: string): Promise<void>;
  downloadEpisode(episodeId: string): Promise<void>;
  refreshAll(): Promise<void>;
}

export type NowPlayingEntry = {
  songId: string;
  title: string;
  artist: string;
  albumTitle?: string;
  albumId?: string;
  /** Resolved by the adapter, like every other cover the app renders. This
   * used to be a raw Subsonic coverArt id, which no consumer could turn into
   * an image — so the shelf drew rows of bare text. */
  cover: CoverSource;
  username: string;
  minutesAgo?: number;
};

export interface DiscoveryApi {
  getRandomSongs(opts?: { size?: number; genre?: string; fromYear?: number; toYear?: number }): Promise<Song[]>;
  getNowPlaying(): Promise<NowPlayingEntry[]>;
}

export type ServerPlayQueue = {
  songIds: string[];
  currentSongId?: string;
  positionMs?: number;
  changed?: string;
  changedBy?: string;
};

interface QueueApi {
  get(): Promise<ServerPlayQueue | null>;
  save(input: { songIds: string[]; currentSongId?: string; positionMs?: number }): Promise<void>;
}

export type Bookmark = {
  songId: string;
  /** Playback position in milliseconds. */
  positionMs: number;
  comment?: string;
  changed?: string;
};

interface BookmarksApi {
  list(): Promise<Bookmark[]>;
  /** Creates or replaces the bookmark for `songId` — Subsonic upserts on the
   * same call, no distinct update method. */
  create(input: { songId: string; positionMs: number; comment?: string }): Promise<void>;
  remove(songId: string): Promise<void>;
}

export type InternetRadioStation = {
  id: string;
  name: string;
  streamUrl: string;
  homepageUrl?: string;
};

interface RadioApi {
  list(): Promise<InternetRadioStation[]>;
  create(input: { name: string; streamUrl: string; homepageUrl?: string }): Promise<void>;
  update(input: { id: string; name: string; streamUrl: string; homepageUrl?: string }): Promise<void>;
  remove(id: string): Promise<void>;
}

export type Share = {
  id: string;
  url: string;
  description?: string;
  created?: string;
  expires?: string;
  visitCount?: number;
};

/**
 * The server does not offer this at all — as opposed to a request that failed.
 * A screen says "your server doesn't do that" for this one, and "check your
 * connection" only for everything else.
 */
export class ServerFeatureUnavailableError extends Error {
  constructor(message = 'This server does not offer this feature') {
    super(message);
    this.name = 'ServerFeatureUnavailableError';
  }
}

/** A playlist edit's song is no longer where it said — the playlist changed
 *  elsewhere. Refused rather than guessed at; the caller reloads. */
export class PlaylistChangedError extends Error {
  constructor(message = 'The playlist changed since it was loaded') {
    super(message);
    this.name = 'PlaylistChangedError';
  }
}

interface SharesApi {
  list(): Promise<Share[]>;
  /** Creates a public share URL for an album/playlist/track id and returns
   * the created record. Nullable so callers can toast an error instead of
   * throwing — the URL is what they actually need. */
  create(input: { itemId: string; description?: string; expiresAtMs?: number | null }): Promise<Share | null>;
  update(input: { id: string; description?: string; expiresAtMs?: number | null }): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface AuthApi {
  connect(
    serverUrl: string,
    username: string,
    password: string
  ): Promise<{ success: boolean; message?: string }>;
  ping(): Promise<boolean>;
  startScan(): Promise<{ success: boolean; message?: string }>;
  disconnect(): void;
}

export interface AlbumsApi {
  list(): Promise<Album[]>;
  get(id: string): Promise<AlbumDetail>;
}

export interface ArtistsApi {
  list(): Promise<Artist[]>;
  get(id: string): Promise<ArtistDetail>;
  /**
   * Server-derived "top songs" for one artist — Subsonic's getTopSongs uses
   * Last.fm playcount rankings, Jellyfin/Emby fall back to per-user play
   * count. Distinct from the app's own MostPlayed section (that reads local
   * stats), which is only useful once the user has played anything.
   */
  getTopSongs?(artistName: string, limit?: number): Promise<Song[]>;
}

export interface GenresApi {
  list(): Promise<string[]>;
}

export interface PlaylistsApi {
  list(): Promise<Playlist[]>;
  get(id: string): Promise<PlaylistDetail>;
  create(name: string): Promise<string>;
  rename(id: string, newName: string): Promise<void>;
  /** Writes reject when the server refuses; none resolves with a failure to read. */
  addSong(playlistId: string, songId: string): Promise<void>;
  /** Removes one entry; `position` picks which copy of a repeated song
   *  (`providers/server/playlistEntries.ts` has the rule). */
  removeSong(playlistId: string, songId: string, position?: number): Promise<void>;
  /** Moves the entry at `from`, which must still be `songId`, to index `to`. */
  moveSong(playlistId: string, move: PlaylistMove): Promise<void>;
  delete(id: string): Promise<void>;
}

export type PlaylistMove = { songId: string; from: number; to: number };

export type StarredItemType = 'song' | 'album';

export interface StarredApi {
  list(): Promise<{
    songs: Song[];
    albums: Album[];
  }>;
  add(id: string, type?: StarredItemType): Promise<void>;
  remove(id: string, type?: StarredItemType): Promise<void>;
}

/** Five stars written back to the server; zero clears. See docs/integrations.md. */
export interface RatingsApi {
  set(id: string, rating: number): Promise<void>;
}

export interface LyricsApi {
  getBySongId(songId: string): Promise<LyricsResult | null>;
}

export type LyricLine = {
  startMs: number;
  text: string;
};

export type LyricsResult = {
  /**
   * Whether `startMs` on each line means anything.
   *
   * This was the literal type `true`, which read as "we only support synced
   * lyrics" but landed as "unsynced lyrics are silently dropped" — both
   * adapters returned null the moment a track's lyrics had no timings, so a
   * plain `.txt` or an untimed tag showed nothing at all. Unsynced lyrics are
   * still lyrics; they just can't be followed along, so every line arrives
   * with `startMs: 0` and the UI shows them as a plain block.
   */
  synced: boolean;
  lines: LyricLine[];
};

export type SearchApi = {
  search: (query: string) => Promise<{
    albums: Album[];
    artists: Artist[];
    songs: Song[];
  }>;
};
