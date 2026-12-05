This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Project layout

- Entry: `index.ts` -> `src/App.tsx` (a simple five-tab shell: Feed, Search, Library, Agent, Settings; no router needed). `src/library.ts` holds queue / watch later / liked / history; `src/player.tsx` is the shared full-player context.
- `src/llm/` LLM provider interface plus Gemini and Claude implementations. Agent code must only use `LLMProvider`.
- `src/youtube/` YouTube Data API v3 calls, on-phone search cache, daily quota tracking.
- `src/agent/` profile, feedback memory, scoring, LLM prompts, and the feed refill pipeline.
- Pure logic tests: `npm test` (node test runner via tsx). Type check: `npm run typecheck`.
- Saved data: `src/storage.ts` (AsyncStorage JSON), API keys in `src/secrets.ts` (expo-secure-store). To change how saved data is shaped, add a numbered step to `src/migrations.ts`; never edit a step that has shipped.
- Network calls go through `request()` in `src/net.ts` (timeouts, `NetworkError`). YouTube quota is counted in `get()` only after YouTube answers.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
