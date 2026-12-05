/**
 * API keys live in the phone's secure storage (Android Keystore / iOS Keychain), not in plain
 * app storage, and are left out of Android's cloud backup by expo-secure-store's config plugin.
 */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

// Secure-store keys may only use letters, digits, ".", "-" and "_".
const fullName = (name: string) => `me-tube.${name}`;

/** expo-secure-store, loaded on first use so pure-logic tests (plain Node) never touch native code. */
const nativeStore: SecretStore = {
  get: (name) => native().getItemAsync(fullName(name)),
  set: (name, value) => native().setItemAsync(fullName(name), value),
  remove: (name) => native().deleteItemAsync(fullName(name)),
};

function native(): typeof import('expo-secure-store') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store');
}

let store: SecretStore = nativeStore;

export const secrets: SecretStore = {
  get: (name) => store.get(name),
  set: (name, value) => store.set(name, value),
  remove: (name) => store.remove(name),
};

/** For tests. */
export function setSecretStore(s: SecretStore) {
  store = s;
}
