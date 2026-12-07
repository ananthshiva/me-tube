import { playlists } from '../playlists';
import { Video } from '../youtube/types';
import { showActions } from './ActionSheet';
import { askText } from './TextPrompt';

/** Lets the sheet finish closing before the next dialog opens (iOS can't show two at once). */
const afterSheet = () => new Promise((r) => setTimeout(r, 350));

/** Asks for a name and creates an empty playlist (or one holding `first`). Returns its id. */
export async function newPlaylistDialog(first?: Video): Promise<string | null> {
  const name = await askText('New playlist', { placeholder: 'Name, e.g. Football drills', ok: 'Create' });
  if (!name) return null;
  const p = await playlists.create(name, first ? [first] : []);
  return p.id;
}

/**
 * "Add to playlist": a sheet listing your playlists. Ones that already hold the video show a
 * check, and tapping them takes it out again; "New playlist…" creates one with the video in it.
 */
export async function addToPlaylistMenu(v: Video) {
  const list = await playlists.all().catch(() => null);
  if (!list) return; // storage busy: the next tap tries again
  showActions('Add to playlist', v.title, [
    {
      text: '＋ New playlist…',
      onPress: async () => {
        await afterSheet();
        await newPlaylistDialog(v);
      },
    },
    ...list.map((p) => {
      const has = p.videos.some((x) => x.id === v.id);
      return {
        text: `${has ? '✓' : '　'} ${p.name}`,
        onPress: () => (has ? playlists.removeVideo(p.id, v.id) : playlists.addVideo(p.id, v)),
      };
    }),
  ]);
}
