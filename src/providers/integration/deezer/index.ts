export { createDeezerClient } from './client';
export type { DeezerConfig } from './client';
export { createDeezerCatalog } from './catalog';
export type { DeezerCatalog } from './catalog';
export {
  getDeezerAlbum,
  getDeezerArtist,
  getDeezerArtistsByGenreId,
  getDeezerChartAlbums,
  getDeezerChartArtists,
  getDeezerGenreList,
  getDeezerArtistAlbums,
  getDeezerArtistTopTracks,
  getDeezerRelatedArtists,
  resolveDeezerAlbum,
  resolveDeezerArtistByName,
  searchAlbumPreviews,
  searchDeezerAlbums,
  searchDeezerArtists,
} from './catalog';
