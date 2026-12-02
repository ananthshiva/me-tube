import { loadJSON, removeKeys, saveJSON } from '../storage';

/** Which kinds of videos a mood's feed pulls in. */
export type { LengthMode } from './scoring';
import type { LengthMode } from './scoring';

export interface Mood {
  id: string;
  name: string;
  emoji: string;
  /** The user's own words for what this mood should show. */
  description: string;
  length: LengthMode;
  createdAt: number;
}

export const DEFAULT_MOOD_ID = 'default';

const LIST = 'moods:list';
const ACTIVE = 'moods:active';

export async function loadMoods(): Promise<Mood[]> {
  const moods = await loadJSON<Mood[]>(LIST, []);
  if (moods.length) return moods;
  // First run (or upgrade from before moods): one mood that keeps the existing preferences.
  const first: Mood = { id: DEFAULT_MOOD_ID, name: 'For you', emoji: '✨', description: '', length: 'shorts', createdAt: Date.now() };
  await saveJSON(LIST, [first]);
  return [first];
}

export async function saveMoods(moods: Mood[]): Promise<void> {
  await saveJSON(LIST, moods);
}

export async function loadActiveMoodId(): Promise<string> {
  return loadJSON<string>(ACTIVE, DEFAULT_MOOD_ID);
}

export async function saveActiveMoodId(id: string): Promise<void> {
  await saveJSON(ACTIVE, id);
}

export function newMoodId(): string {
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Forget everything stored for a deleted mood (profile, chat, reactions, query cursor). */
export async function deleteMoodData(id: string): Promise<void> {
  await removeKeys(`mood:${id}:`);
}
