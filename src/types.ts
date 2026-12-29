export type StreamType = 'live' | 'vod' | 'series';

export type ThemeId = 'sky' | 'amoled' | 'cinema';

export interface Credentials {
  id: string;
  label: string;
  mode: 'xtream' | 'm3u';
  serverUrl: string;
  username: string;
  password: string;
}

export interface CategoryItem {
  id: string;
  type: StreamType;
  name: string;
}

export interface StreamItem {
  streamId: string;
  type: StreamType;
  name: string;
  searchName: string;
  categoryId: string;
  iconUrl: string;
  ext: string;
  rating?: string;
}

export interface EpgItem {
  title: string;
  description: string;
  start: string;
  stop: string;
}

export interface EpisodeItem {
  id: string;
  episodeNum: number;
  title: string;
  season: number;
  ext: string;
  plot?: string;
  cover?: string;
}

export interface SeriesDetails {
  name: string;
  cover: string;
  plot: string;
  genre: string;
  rating: string;
  seasons: Record<string, EpisodeItem[]>;
}
