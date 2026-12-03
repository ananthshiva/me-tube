import { createContext, useContext } from 'react';
import { Video } from './youtube/types';

export interface PlayerApi {
  /** Open the full player on a video (optionally from a position in seconds). */
  play: (video: Video, start?: number) => void;
  /** Start playing the queue from the top. */
  playQueue: () => void;
}

export const PlayerContext = createContext<PlayerApi>({ play: () => {}, playQueue: () => {} });
export const usePlayer = () => useContext(PlayerContext);
