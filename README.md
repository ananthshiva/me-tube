# me-tube

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE.md)

A personal YouTube Shorts app whose feed is picked by an AI agent. You tell the agent what you like in plain words, it turns that into YouTube searches, ranks what comes back, and learns from your likes, skips and watch time.

- **No server.** The phone calls YouTube and the AI directly with your own keys.
- **AI: Gemini (free), Claude or OpenAI.** The agent talks to a small `LLMProvider` interface, so switching is a toggle in Settings.
- **Playback uses YouTube's official IFrame player**, so videos play the way YouTube allows embeds to play.
- Keys stay on your phone. Nothing is sent anywhere except YouTube and the AI provider you pick.
- Source-available under the [PolyForm Noncommercial License](LICENSE.md): free to use, study and modify for any noncommercial purpose.

## Screenshots

<!-- Add screenshots to docs/screenshots/ and replace the placeholders below. -->

| Feed | Moods | Agent | Settings |
|---|---|---|---|
| _coming soon_ | _coming soon_ | _coming soon_ | _coming soon_ |

## What you need

- A **YouTube Data API v3 key** (free, from Google Cloud).
- An **AI key** from one of: **Gemini** (free tier, from Google AI Studio), **Claude** (Anthropic) or **OpenAI**.
- Node.js 20+ and the Expo Go app to try it, or a free Expo account to build an Android `.apk`.

How to get each key is under [Getting the two keys](#getting-the-two-keys). You use your own keys and your own quota; this project doesn't provide any.

## Run it on your phone (about 10 minutes)

You need a computer with [Node.js 20+](https://nodejs.org) for the first step only, to serve the app to your phone while you try it.

1. Install **Expo Go** on your phone: [Android](https://play.google.com/store/apps/details?id=host.exp.exponent) · [iPhone](https://apps.apple.com/app/expo-go/id982107779).
2. On the computer:
   ```bash
   git clone https://github.com/ananthshiva/me-tube
   cd me-tube
   npm install
   npx expo start
   ```
3. A QR code appears. **Android:** scan it from Expo Go. **iPhone:** scan it with the Camera app.
   If the phone and computer are on different networks, run `npx expo start --tunnel` instead.
4. The app opens on **Settings**. Paste the two keys below, tap **Test** on each, then **Save**.
5. Go to **Agent** and describe what you want, e.g. *"cooking hacks, street food, football skills, no pranks"*.
6. Go to **Feed** and swipe.

> Expo Go needs the computer running `npx expo start`. To install the app for good, see the next section.

## Install it as a real Android app (no computer needed afterwards)

Expo's free cloud build service (EAS) turns the project into an `.apk` you install once. After that the app runs on its own, with no laptop and no server.

1. Make a free account at [expo.dev/signup](https://expo.dev/signup).
2. In the `me-tube` folder on your computer:
   ```bash
   git pull
   npx eas-cli@latest login
   npx eas-cli@latest build -p android --profile preview
   ```
   Answer **Yes** to the questions: create an EAS project, and generate a new Android keystore. The first one adds a `projectId` to `app.json`; that's expected (commit it if you like).
3. The build runs in Expo's cloud. On the free plan it usually takes 10–30 minutes, depending on the queue. When it finishes, the terminal prints a link and a QR code. You can also find it at [expo.dev](https://expo.dev) → your project → **Builds**.
4. Open that link **on your phone** and download the `.apk`. When Android asks, allow your browser to **install unknown apps**, then tap **Install**. If Play Protect warns about an unknown developer, choose **Install anyway**. That's expected for a personal app that isn't on the Play Store.
5. Open **me-tube** from your app drawer and enter your keys in Settings again. The installed app keeps its own settings, separate from Expo Go.

To ship a code change later, pull it and run the same `build` command again, then install the new `.apk` over the old one. Your settings and history are kept.

iPhone: a standalone install needs a paid Apple developer account, so keep using Expo Go there.

## Search, queue and library

- **Search tab:** find any video, with filters for *Any length*, *Under 4 min*, *4–20 min* and *Over 20 min*. Each new search uses 1 of your ~100 daily searches, and the tab shows how many are left. Re-running a search within 24 hours (including from **Recent**) is free. **Load more** is another search. **Pasting a YouTube link** plays it straight away without a search.
- **Player:** tapping any video opens a player with YouTube's controls, plus **Like**, **Watch later**, **⏭ Next** and an **Up next** list you can reorder or trim. When a video ends, the next one in the queue starts automatically. Anything you play is added to History and won't show up in your feeds again.
- **Queue anywhere:** **+** on a search result adds it to the queue. **⋯** (in Search, Library, or the feed's side buttons) gives *Play now*, *Play next*, *Add to queue*, *Watch later* and *Open in YouTube*.
- **Library tab:** Queue (▶ Play queue, move up/down, remove), Watch later (▶ Play all), Liked (from the feed or player) and History (last 100). Everything is stored on the phone.

## Moods and full-length videos

**Moods** are separate feeds. Tap **＋ Mood** at the top of the feed, give it a name and emoji, describe what you want in your own words ("calm travel, cozy cooking, nothing loud"), and choose a length:

| Length | What the feed shows |
|---|---|
| Shorts | Only Shorts (up to *Longest Short*, default 3 min), played whole |
| Mix | Shorts plus 4–20 minute videos |
| Full videos | Only longer videos (4 min to 3 h) |

The agent turns the description into that mood's own searches. Each mood keeps its own preferences, Agent chat and learning, so likes, dislikes and skips in *Gym* never change *Chill*. The only thing moods share is the list of videos you've already seen, so nothing repeats. Tap a mood to switch; the feed you left is kept, so switching back is instant. Long-press a mood to edit or delete it. The Agent tab always talks about the mood you're in.

**Longer videos** play as a looping preview of the first *Preview length* seconds (default 60, in Settings). Near the end of the preview a **▶ Watch full video (X min left)** button appears, and the **⤢ Full** button works any time. Either one opens the whole video with YouTube's normal controls, picking up where the preview was. Choosing to watch in full is the strongest "more like this" signal the agent gets.

Longer videos cost the same quota as Shorts. A search is 100 units whatever the length, so a *Mix* or *Full videos* mood just aims the same searches differently.

## Free limits

| Service | Free limit | What it means here |
|---|---|---|
| YouTube Data API | 10,000 units/day (search = 100, video details = 1 per 50 videos) | About 100 searches a day. Each refill uses 2 (sometimes 3), and searches are cached for 24 h, so a day's quota is a few hours of steady scrolling. Settings shows what's left. Resets at midnight Pacific (1:30 PM IST). |
| Gemini API (AI Studio) | Per-minute and per-day request caps per model, which Google changes from time to time (see your [AI Studio rate limits](https://aistudio.google.com/)) | One ranking call per refill, one per Agent message, one per 15 reactions. When a model is busy or capped, the app retries, then switches to Flash-Lite, which has its own allowance. |
| Expo EAS builds | A monthly number of free cloud builds (see [expo.dev/pricing](https://expo.dev/pricing)) | Only used when you build a new APK. Using the app itself costs nothing. |
| Expo Go | Free, unlimited | Needs your computer running `npx expo start`. |

## Getting the two keys

### 1. Gemini API key (free)

1. Go to **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with a Google account.
2. Click **Create API key** (accept the terms, let it create a project if it asks).
3. Copy the key (starts with `AIza…`) into **Settings → AI agent → Gemini API key**.

If Google answers "overloaded" (503) or "rate limited" (429), the app retries with backoff and then falls back to `gemini-flash-lite-latest`, which has its own free-tier capacity. The model field defaults to `gemini-flash-latest`, which always points at Google's current Flash model. The free tier allows a limited number of requests per minute and per day, which is why the app ranks videos 30 at a time in a single call instead of one call per video.

### 2. YouTube Data API v3 key (free)

1. Go to **[console.cloud.google.com](https://console.cloud.google.com/)** and create a project (or reuse the one AI Studio made).
2. Open **[YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)** and click **Enable**.
3. Go to **APIs & Services → Credentials → Create credentials → API key**.
4. Recommended: click the key, under **API restrictions** choose *Restrict key* and tick only **YouTube Data API v3**. Leave *Application restrictions* on **None** (an Android/iOS app restriction would block Expo Go).
5. Paste it into **Settings → YouTube**.

The free quota is 10,000 units a day. A search costs 100, so that's about **100 searches a day**. The app caches every search on the phone for 24 hours, pages deeper into cached searches before spending a new one, and shows today's usage in Settings. Quota resets at midnight Pacific time.

## How the agent works

```
You (chat / mood description) ──► Agent (LLM) ──► mood profile: summary, specific search queries
                                                   (with -exclusions), favourite channels, avoid-list
Feed needs more:
  1. Channel pool   new uploads from channels this mood's likes/full-watches favour
                    (free RSS feed, or 1 unit via the uploads playlist)
  2. Discovery      1–2 searches from the mood's best-performing queries
                    (only 1 if the channel pool already gave 20+ fresh videos)
                    cached unseen results first ─► next page ─► "only newer than last time"
  3. Filter (free)  already seen · wrong length · avoid-list · disliked channels · spam · duplicate titles
  4. Rank           top 30 by keyword + channel score ─► ONE LLM call scores them 0–10 ─► queue
  5. Learn          per-query yield (kept / returned): weak queries drop out of rotation

You react: ♥ like · ✕ less like this · swipe away fast (skip) · watch · watch full
  ─► this mood's channel scores update instantly (other moods are untouched)
  ─► every 15 reactions (sooner if half the queries are weak), the LLM rewrites the mood's
     queries from the new reactions + query yields, and leaves a note in the Agent chat
```

### When limits run out

- **AI busy or out of free requests** (any provider): Gemini first retries and switches to Flash-Lite; Claude and OpenAI retry twice. If it still fails, the feed shows a short note and ranks by keywords, and the app leaves the AI alone for 5 minutes instead of retrying on every video and reaction. Switching provider or pasting a new key lifts that pause at once. Agent chat shows the error, and your message stays in the chat. A mood created while the AI is down gets simple searches from its description and is redone by the AI once it's back.
- **YouTube searches used up:** the feed keeps playing from searches already saved on the phone and free channel feeds, then shows "Today's YouTube search quota is used up" until it resets (1:30 PM IST). If YouTube says the quota is gone before the app's own counter does (for example, the same key is used elsewhere), the app believes YouTube and stops searching for the day. Pasted links and already-loaded videos still play.

### Watch history, and what the AI sees

- **Seen videos** are a list of video IDs on the phone (up to 10,000, about 110 KB), shared by all moods. Every result is checked against it *before* ranking, so a repeat never costs an AI call. Videos that were filtered out or ranked low are marked seen too, so they're never fetched again.
- **Searches don't re-fetch what you've seen**: each search's unseen results are kept on the phone and used up first. After that the app continues to the next page instead of repeating page 1. When every page is used, it asks YouTube only for videos uploaded since the last search.
- **Reactions** (like, skip, watch, full) are kept per mood, up to the last 200. The AI never gets this list. Each update sends only the reactions since the previous update (at most 30, one short line each), plus each query's kept rate. The AI then folds them into the mood's profile.
- **A mood can't drift into another topic.** Each mood remembers the description its searches were built from. If they don't match (an edit, or data from an older version), the mood is rebuilt from its description before the feed uses it. The searches from your description and your own chat messages are the mood's core: learning from reactions can add searches and channels you liked *in that mood*, but never removes the core, and never makes up more than half the rotation. Reactions are credited to the mood a video was picked for, even if you switch moods mid-video.
- **Every AI call stays small**: ranking sends the mood's 1–3 sentence summary, the avoid-list, the names of up to 15 liked/disliked channels, and 30 short video entries. Its size doesn't grow with how much you've watched.

## Switching to Claude or OpenAI

- **Claude:** Settings → AI agent → **Claude**, paste an Anthropic key from [console.anthropic.com](https://console.anthropic.com/settings/keys). The model defaults to `claude-haiku-5-5`.
- **OpenAI:** Settings → AI agent → **OpenAI**, paste a key from [platform.openai.com/api-keys](https://platform.openai.com/api-keys) (the account needs API credit; a ChatGPT subscription doesn't include it). The model defaults to `gpt-5-mini`; any chat model name works.

Tap **Test AI key**, then **Save**. Nothing else changes: every provider implements `src/llm/types.ts`.

To add another provider, implement `LLMProvider.complete()` in `src/llm/` and add a case to `createProvider()` in `src/llm/index.ts`.

## Crash reporting (optional)

Installed builds can send crash reports to [Sentry](https://sentry.io). It is off unless you give the build a Sentry DSN, and it never runs in Expo Go or the dev server.

What is sent: the error, its stack trace, the phone model and OS version, and the app version. Before anything leaves the phone, API keys (the ones saved in Settings, plus anything shaped like a Google, Anthropic or OpenAI key), URL query strings, request bodies, console output and user identifiers such as IP address are removed. There are no screenshots, session replays or performance traces. The scrubbing lives in `src/telemetry/scrub.ts`.

To turn it on:

1. Create a free Sentry account and a **React Native** project. Copy its DSN from **Project settings → Client Keys (DSN)**.
2. Add it to your EAS project, for both the `preview` and `production` environments:
   ```bash
   npx eas-cli@latest env:create --name EXPO_PUBLIC_SENTRY_DSN --value "<your DSN>" --environment preview --environment production --visibility plaintext
   ```
3. Optional, for readable stack traces: create an auth token in Sentry (**Settings → Auth Tokens**) and add it with your org and project slugs:
   ```bash
   npx eas-cli@latest env:create --name SENTRY_AUTH_TOKEN --value "<token>" --environment preview --environment production --visibility secret
   npx eas-cli@latest env:create --name SENTRY_ORG --value "<org-slug>" --environment preview --environment production --visibility plaintext
   npx eas-cli@latest env:create --name SENTRY_PROJECT --value "<project-slug>" --environment preview --environment production --visibility plaintext
   ```
   Without the token, builds still succeed; source maps just aren't uploaded.
4. Build again (`npx eas-cli@latest build -p android --profile preview`) and install the new `.apk`.

Nothing secret is committed: `app.config.js` reads these from the environment.

## Code map

| Path | What it does |
|---|---|
| `src/llm/` | `LLMProvider` interface, Gemini (REST), Claude (Messages API) and OpenAI (Chat Completions) providers, all over fetch |
| `src/youtube/` | Data API calls, 24h search cache, video detail cache, daily quota counter |
| `src/agent/agent.ts` | The three prompts: chat → profile, batch ranking, refine-from-feedback |
| `src/agent/feed.ts` | Refill pipeline (search → filter → rank → queue), mood setup |
| `src/agent/moods.ts` | Mood list, active mood; per-mood memory lives in `memory.ts` |
| `src/agent/scoring.ts` | Pure scoring helpers (skip detection, affinity, keyword fallback) |
| `src/components/ShortPlayer.tsx` | YouTube IFrame player in a WebView |
| `src/screens/` | Feed (vertical swipe), Search, Library, Agent (chat + profile), Settings (keys, quota) |
| `src/telemetry/` | Optional Sentry crash reporting and the scrubber that strips keys and personal data |
| `src/library.ts`, `src/player.tsx`, `src/components/PlayerModal.tsx` | Queue / watch later / liked / history, and the shared full player |

```bash
npm test           # unit tests for the pure logic
npm run typecheck  # TypeScript
```

GitHub Actions runs both on every pull request and on pushes to `main` (`.github/workflows/ci.yml`).

## Disclaimer

me-tube is an independent project. It is **not affiliated with, endorsed by, or sponsored by YouTube or Google LLC**, or by Anthropic or OpenAI. YouTube and Gemini are trademarks of Google LLC.

Videos are played through YouTube's official embedded player and fetched with the official YouTube Data API using your own key. By using this app you agree to follow the [YouTube Terms of Service](https://www.youtube.com/t/terms) and the [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service), as well as the terms of whichever AI provider you use. You are responsible for your own API keys, usage and quota.

## License

me-tube is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). In short:

- You **may** use, copy, modify and share it for any noncommercial purpose: personal use, study, research, hobby projects, and use by charities, schools and public bodies.
- You **may not** use it, or anything built from it, for commercial purposes, such as selling it, publishing it in an app store for profit, or running it as a paid service.
- Anyone you share it with must receive the license terms and the `Required Notice` line at the top of [LICENSE.md](LICENSE.md).

This is not an OSI-approved open-source license. For commercial use, contact the author.

## Credits

Created and maintained by **Ananth** ([@ananthshiva](https://github.com/ananthshiva)).

If you build on me-tube or share it, please credit the original project and link back to https://github.com/ananthshiva/me-tube.
