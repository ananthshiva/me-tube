/** What the agent believes you want. Built from your chat messages and refined from your likes/skips. */
export interface Profile {
  /** Plain-language description of your taste, written by the agent. */
  summary: string;
  /** YouTube search queries the feed rotates through. */
  queries: string[];
  /** Channel names you mentioned; turned into searches too. */
  favoriteChannels: string[];
  /** Topics/keywords to keep out of the feed. */
  avoid: string[];
  updatedAt: number;
}

export const EMPTY_PROFILE: Profile = {
  summary: '',
  queries: [],
  favoriteChannels: [],
  avoid: [],
  updatedAt: 0,
};

export type FeedbackAction = 'like' | 'dislike' | 'skip' | 'watch';

export interface FeedbackEvent {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  action: FeedbackAction;
  watchedSec: number;
  durationSec: number;
  at: number;
}

export interface ChatMessage {
  role: 'user' | 'agent';
  text: string;
  at: number;
}

/** channelId -> affinity score learned from your reactions. */
export type ChannelAffinity = Record<string, { title: string; score: number }>;
