export interface Video {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  thumbnail: string;
  durationSec: number;
  views: number;
  publishedAt: string;
}

/**
 * Only the first few hundred characters of a description are ever used (ranking, avoid-list,
 * keyword match). Storing whole descriptions made stored lists big enough that Android's
 * storage refused to read them back (about 2 MB per entry), which silently emptied them.
 */
export const DESCRIPTION_CHARS = 300;
export const slimVideo = (v: Video): Video =>
  v.description.length > DESCRIPTION_CHARS ? { ...v, description: v.description.slice(0, DESCRIPTION_CHARS) } : v;
