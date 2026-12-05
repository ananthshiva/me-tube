import { moveKeysToSecureStore } from './settings';
import { loadJSONForUpdate, saveJSON } from './storage';

/**
 * Upgrades for data saved on the phone by older versions of the app.
 *
 * The phone remembers which upgrades have run (SCHEMA_KEY). At launch, every step newer than
 * that runs once, in order, before anything is loaded. To change how something is stored:
 * add a step with the next version number that converts the old format to the new one.
 * Never edit or renumber a step that has shipped: phones that already ran it won't run it again.
 *
 * A step must be safe to run twice (it can fail part-way and run again on the next launch),
 * and the app must still work with the old format if it hasn't run yet.
 */
export interface Migration {
  version: number;
  name: string;
  run(): Promise<void>;
}

export const MIGRATIONS: Migration[] = [{ version: 1, name: 'Move API keys to secure storage', run: moveKeysToSecureStore }];

export const SCHEMA_KEY = 'schema:version';

export interface MigrationResult {
  from: number;
  to: number;
  /** The step that failed, if one did. It runs again next launch; later steps wait for it. */
  failed?: string;
}

export async function runMigrations(list: Migration[] = MIGRATIONS, onError: (e: unknown) => void = () => {}): Promise<MigrationResult> {
  // If the version can't be read, skip upgrades this launch rather than run them twice.
  const stored = await loadJSONForUpdate<unknown>(SCHEMA_KEY, 0);
  const from = typeof stored === 'number' && Number.isFinite(stored) ? stored : 0;
  let to = from;
  for (const m of [...list].sort((a, b) => a.version - b.version)) {
    if (m.version <= to) continue;
    try {
      await m.run();
    } catch (e) {
      onError(e);
      return { from, to, failed: m.name };
    }
    await saveJSON(SCHEMA_KEY, m.version);
    to = m.version;
  }
  return { from, to };
}
