# me-tube

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

## Your feed. Your rules.

YouTube's feed is built to keep you watching. **me-tube is built to show you what you asked for.**

Tell it in plain words what you're in the mood for, like *"street food, football skills, calm travel vlogs, no pranks"*. An AI agent turns that into a feed made just for you. No mystery algorithm and no endless rabbit holes. Just the videos you came for.

**A feed for every mood.** Make as many moods as you want, each with its own name and description: *Gym*, *Chill*, *Learn something*. Each one has its own taste and learns on its own, so a late-night *Chill* session never leaks into your *Gym* feed. Switch moods with one tap, and the feed you left is right where you left it.

**You're in control, and you can see it.** The Agent tab shows exactly what your feed is built from: the searches, the favourite channels and the things it avoids. Don't like something? Just say *"more cooking, fewer reaction videos"* and it retunes. You can edit or delete a mood any time.

**It learns, quietly.** Likes, skips, and how long you actually watch all shape what comes next. Everything you've already seen stays out of your feed, so videos don't repeat.

**No comments, on purpose.** me-tube leaves out comment sections completely. No pile-ons, no hot takes, no doom-scrolling through replies. Just the video.

**Shorts, full videos, or both.** Choose a length for each mood: only Shorts, a mix, or full-length videos. Longer videos open as a quick preview, and one tap watches the whole thing.

**Queue it up.** Search any video, then add it to your queue, play it next or save it for later. Reorder or trim *Up next*, and the next video starts on its own. Liked videos, Watch later and History are all in your Library.

**Playlists, by hand or by prompt.** Add any video to your own playlists, or describe one ("30 min of beginner football drills") and the agent builds it for you.

**Private by design.** No account and no server. Your keys, history and preferences stay on your phone. It only talks to YouTube and the AI you pick.

**Free to run.** BYOK- Bring your own free YouTube key and a free Gemini key, or use Claude or OpenAI if you prefer.

*Watch with intent. me-tube.*

## At a glance

- **No server.** The phone calls YouTube and the AI directly with your own keys.
- **AI: Gemini (free tier), Claude or OpenAI.** The agent talks to a small `LLMProvider` interface, so switching is a toggle in Settings.
- **Playback uses YouTube's official IFrame player**, so videos play the way YouTube allows embeds to play.
- **Your keys stay on your phone,** in its secure storage (Android Keystore), and are left out of cloud backups. They are only sent to YouTube and to the AI provider you pick.
- **Open source** under the [GNU AGPL v3](LICENSE).

## Screenshots

<!-- Add screenshots to docs/screenshots/ and replace the placeholders below. -->

| Feed | Moods | Agent | Settings |
|---|---|---|---|
| _coming soon_ | _coming soon_ | _coming soon_ | _coming soon_ |

---

# Setup guide

This guide assumes you have never used Google Cloud or Expo before. Expect about 15 minutes.

**The 4 steps:**

1. [Get a YouTube Data API key](#step-1-get-a-youtube-data-api-key) (free)
2. [Get an AI key](#step-2-get-an-ai-key): Gemini (free), Claude or OpenAI (both paid)
3. [Install the app](#step-3-install-the-app): download the APK on Android, or use Expo Go on iPhone
4. [Paste your keys into the app](#step-4-paste-your-keys-into-the-app)

If something goes wrong, see [Troubleshooting](#troubleshooting).

> **Keep your keys secret.** An API key is like a password: anyone who has it can use up your quota or credit. Don't post your keys in screenshots, issues or chats, and never commit them to Git.

## Step 1: Get a YouTube Data API key

This key lets the app search YouTube. It's free and needs no credit card. You get 10,000 "units" a day, which is about 100 searches.

**1a. Create a Google Cloud project**

1. Open **[console.cloud.google.com](https://console.cloud.google.com/)** and sign in with your Google account.
2. The first time, accept the Terms of Service (pick your country and click **Agree and continue**).
3. At the top of the page, click the **project picker** (it says *Select a project*, or shows a project name).
4. In the window that opens, click **New project**.
5. Type a **Project name**, for example `me-tube`. Leave *Location* as it is, and click **Create**.
6. Wait a few seconds for the notification, then open the project picker again and **select `me-tube`**. Make sure its name now shows at the top of the page.

**1b. Turn on the YouTube Data API v3**

1. Open the **[YouTube Data API v3 page](https://console.cloud.google.com/apis/library/youtube.googleapis.com)** (or use the search bar at the top: type `YouTube Data API v3` and click it).
2. Check that your `me-tube` project is selected at the top.
3. Click the blue **Enable** button. When it's done, you'll land on the API's overview page and the button changes to *Manage*.

**1c. Create the API key**

1. In the left menu, go to **APIs & Services → Credentials** (direct link: [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials)).
2. Click **+ Create credentials** at the top, then choose **API key**.
3. A window shows your new key. Click the copy icon and **save it somewhere safe** for now, such as a password manager or a private note.

**1d. Restrict the key (recommended)**

Restricting the key means that if it ever leaks, it can only be used for YouTube searches.

1. On the **Credentials** page, click the name of your new key (for example *API key 1*). You can rename it to `me-tube YouTube`.
2. Under **API restrictions**, choose **Restrict key**.
3. In the dropdown, tick only **YouTube Data API v3**, then click **OK**.
4. Under **Application restrictions**, leave **None** selected. An *Android apps* or *iOS apps* restriction would block the app, because it calls the API directly.
5. Click **Save**. Changes can take up to 5 minutes to take effect.

You'll paste this key into the app in [Step 4](#step-4-paste-your-keys-into-the-app).

## Step 2: Get an AI key

You only need **one** of these. If you're not sure, pick **Gemini**: it has a free tier and needs no credit card.

| Provider | Cost | Default model in the app | Where to get a key |
|---|---|---|---|
| **Gemini** (Google) | Free tier with daily limits | `gemini-flash-latest` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| **Claude** (Anthropic) | Paid: you buy prepaid credits | `claude-haiku-5-5` | [platform.claude.com](https://platform.claude.com/) |
| **OpenAI** | Paid: you add prepaid credit | `gpt-5-mini` | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |

A paid ChatGPT or Claude subscription **does not** include API access. API usage is billed separately.

### Option A: Gemini (free)

1. Open **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with your Google account. Accept the terms if asked.
2. Click **Create API key**.
3. Choose a project. You can pick the `me-tube` project from Step 1. If it isn't in the list, open **Dashboard → Projects** in the left panel, click **Import projects**, select `me-tube`, click **Import**, then come back to **API Keys**. You can also let AI Studio create a new project for you.
4. Copy the key and save it somewhere safe.

Use this AI Studio key for Gemini, **not** the YouTube key from Step 1. Google rejects Gemini requests made with an unrestricted Cloud key, and the YouTube key is restricted to YouTube only.

The free tier allows a limited number of requests per minute and per day, and Google changes those limits from time to time. You can see yours in AI Studio. The app is built to stay within them: it ranks 30 videos in a single call, retries when Gemini is busy, and falls back to `gemini-flash-lite-latest`, which has its own free allowance.

### Option B: Claude (Anthropic, paid)

1. Open the **[Claude Console](https://platform.claude.com/)** and sign up or sign in. This is separate from a claude.ai chat subscription.
2. Add credit: go to **Settings → Billing** and buy prepaid credits. A few dollars lasts a long time with the default `claude-haiku-5-5` model.
3. Open the **[API keys page](https://platform.claude.com/keys/api-keys)** and click **Create key**. If it asks how you'll connect, choose **Continue with an API key**.
4. Give it a name like `me-tube`, keep the other fields as they are, and click **Create**.
5. **Copy the key right away** (it starts with `sk-ant-`). The Console shows it only once. If you lose it, delete it and make a new one.

### Option C: OpenAI (paid)

1. Open **[platform.openai.com](https://platform.openai.com/)** and sign up or sign in. This is separate from a ChatGPT subscription.
2. Add credit: go to **Settings → Billing** and add a payment method and some prepaid credit. Without credit, every request fails.
3. Open **[platform.openai.com/api-keys](https://platform.openai.com/api-keys)** and click **Create new secret key**.
4. Name it `me-tube` and click **Create secret key**.
5. **Copy the key right away** (it starts with `sk-`). It's shown only once.

## Step 3: Install the app

### Android: download the APK (recommended)

No computer needed.

1. On your Android phone, open the **[latest release](https://github.com/ananthshiva/me-tube/releases/latest)** page.
2. Under **Assets**, tap **`me-tube-vX.Y.Z.apk`** to download it.
3. When the download finishes, tap it (or open it from your **Downloads**).
4. Android will ask you to allow your browser to **install unknown apps**. Tap **Settings**, turn on **Allow from this source**, go back and tap **Install**.
5. If Play Protect warns about an unknown developer, tap **More details → Install anyway**. That's normal for an app that isn't on the Play Store.
6. Open **me-tube** from your app drawer and continue with [Step 4](#step-4-paste-your-keys-into-the-app).

To update, download the newer APK from the releases page and install it over the old one. Your settings and history are kept.

### iPhone: use Expo Go

Installing an app on an iPhone outside the App Store needs a paid Apple Developer account, so on iPhone you run me-tube inside the free **Expo Go** app. This needs a computer running alongside: follow [Run with Expo Go](#run-with-expo-go) in the developer section below, then come back to Step 4.

## Step 4: Paste your keys into the app

The app opens on the **Settings** tab the first time (it's also the last tab at the bottom).

1. Under **AI agent**, tap the provider you chose: **Gemini (free)**, **Claude** or **OpenAI**.
2. Paste your AI key into the key field (**Gemini API key**, **Anthropic API key** or **OpenAI API key**). Leave **Model** as it is.
3. Tap **Test AI key**. You should see **Works ✓**.
4. Under **YouTube**, paste your key into **YouTube Data API v3 key** and tap **Test YouTube key**. You should see **Works ✓**.
5. Tap **Save** at the bottom.
6. Go to the **Agent** tab and describe what you want to watch, for example *"cooking hacks, street food, football skills, no pranks"*.
7. Go to the **Feed** tab and swipe up.

If you later switch between the installed app and Expo Go, enter your keys again: they keep separate settings.

To switch AI provider later, go back to Settings, tap another provider, paste its key, test and save. Nothing else changes.

## Troubleshooting

When a **Test** button fails, the app shows the error from Google, Anthropic or OpenAI after `Failed:`. Find it below.

### YouTube key

| What you see | What it means | How to fix it |
|---|---|---|
| `API key not valid. Please pass a valid API key.` | The key was copied wrong. | Copy it again from [Credentials](https://console.cloud.google.com/apis/credentials) (click the key, then **Show key**). Check there are no spaces before or after it. |
| `YouTube Data API v3 has not been used in project … before or it is disabled` | The API isn't turned on in the project the key belongs to. | Do [Step 1b](#step-1-get-a-youtube-data-api-key) with that project selected at the top. Wait 2 to 5 minutes, then test again. |
| `Requests to this API youtube.googleapis.com … are blocked` | The key is restricted to a different API. | Open the key in Credentials and make sure **YouTube Data API v3** is ticked under *API restrictions*. |
| `Requests from this Android client application … are blocked` (or *iOS client*) | The key has an app restriction. | Set *Application restrictions* to **None** and save. |
| `Today's YouTube search quota is used up` | You've used the 10,000 free units for today. | Wait for the reset at midnight Pacific time (1:30 PM IST). Videos already loaded, saved searches and pasted links still play. Settings shows how much you've used. |

### AI key

| What you see | What it means | How to fix it |
|---|---|---|
| Gemini: `API key not valid` or `API_KEY_INVALID` | The key was copied wrong, or it's the YouTube key. | Copy the key from [AI Studio](https://aistudio.google.com/apikey) again. |
| Gemini: `PERMISSION_DENIED` or a message about an unrestricted key | Google blocks Gemini requests from unrestricted Cloud keys. | Create the key in AI Studio (Step 2, Option A). In AI Studio, a key marked **Unrestricted** can be fixed with **Add restrictions → Restrict to Gemini API only**. |
| Gemini: `429` / `RESOURCE_EXHAUSTED` | You've hit the free tier's per-minute or per-day limit. | Wait a minute (or until tomorrow). The app already retries and falls back to Flash-Lite. |
| Gemini: `503` / `overloaded` | Google's servers are busy. | Try again in a minute. The app retries on its own. |
| Claude: `invalid x-api-key` / `authentication_error` | The key is wrong or was deleted. | Create a new key in the [Claude Console](https://platform.claude.com/keys/api-keys). |
| Claude: `Your credit balance is too low` | No prepaid credit left. | Buy credits under **Settings → Billing** in the Console. |
| OpenAI: `Incorrect API key provided` | The key is wrong or was deleted. | Create a new key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys). |
| OpenAI: `Your OpenAI account has no API credit left` | No prepaid credit. | Add credit under **Settings → Billing**. A ChatGPT subscription doesn't count. |
| `model not found` (any provider) | The **Model** field has a typo or an old model name. | Clear the field back to the default shown in [Step 2](#step-2-get-an-ai-key). |

When the AI is down or out of credit, the feed still works: it ranks videos by keywords and leaves the AI alone for 5 minutes.

### Running the app

| What you see | How to fix it |
|---|---|
| `npm install` fails, or `npx expo start` says your Node version is unsupported | Install Node.js 22 or 24 LTS from [nodejs.org](https://nodejs.org) (not 23 or 25), close and reopen the terminal, delete the `node_modules` folder and run `npm install` again. |
| Expo Go says *Project is incompatible with this version of Expo Go* | Update Expo Go from the app store. If the store version is for a different SDK, on Android install the [APK](#android-download-the-apk-recommended) instead. |
| The phone can't connect, or loading spins forever | Make sure both devices are on the same Wi-Fi, or run `npx expo start --tunnel`. Allow Node.js through your computer's firewall if asked. |
| `eas: command not found` | Always run it as `npx eas-cli@latest …`, as shown above. |
| The EAS build fails | Open the build's page on [expo.dev](https://expo.dev) and read the first red error in the logs. Run `npx expo-doctor` in the project folder, which often names the problem. |
| Android won't install the APK | Allow your browser to install unknown apps (Android **Settings → Apps → Special app access → Install unknown apps**). If it says *App not installed* or *package conflicts*, a me-tube signed by someone else (for example one you built yourself) is installed: uninstall it first. |
| Videos say *Video unavailable* or *Playback on other websites has been disabled* | The uploader doesn't allow embedding. The app can't play those; swipe to the next one. |

Still stuck? [Open an issue](https://github.com/ananthshiva/me-tube/issues) with the exact error text, your phone model and how you're running the app. **Never include your API keys.**

---

# For developers

## Install the tools

You need a computer (Windows, macOS or Linux).

1. **Node.js:** install the **LTS** version from [nodejs.org](https://nodejs.org). The app needs Node.js **22.13 or newer** (24 also works). Odd-numbered versions such as 23 and 25 are not supported.
   To check, open a terminal (on Windows, *Command Prompt* or *PowerShell*; on macOS, *Terminal*) and run:
   ```bash
   node --version
   ```
   It should print something like `v22.x.x` or `v24.x.x`.
2. **Git:** install it from [git-scm.com/downloads](https://git-scm.com/downloads). Check with `git --version`.
3. **Download the code and install its packages:**
   ```bash
   git clone https://github.com/ananthshiva/me-tube
   cd me-tube
   npm install
   ```
   `npm install` takes a few minutes the first time. Some warnings are normal; only an `ERR!` line means it failed.

## Run with Expo Go

1. On your phone, install **Expo Go**: [Android (Google Play)](https://play.google.com/store/apps/details?id=host.exp.exponent) · [iPhone (App Store)](https://apps.apple.com/app/expo-go/id982107779).
2. Connect your phone and computer to the **same Wi-Fi network**.
3. [Install the tools](#install-the-tools) if you haven't, then in the `me-tube` folder on your computer, run:
   ```bash
   npx expo start
   ```
4. A QR code appears in the terminal.
   - **Android:** open Expo Go and tap **Scan QR code**.
   - **iPhone:** open the normal **Camera** app, point it at the QR code and tap the link that appears.
5. The first load takes a minute while the app is bundled. Keep the terminal open while you use the app.

If the phone can't connect (for example on office or university Wi-Fi, or when the phone is on mobile data), stop the server with `Ctrl+C` and run `npx expo start --tunnel` instead.

> This project uses Expo SDK 58. Expo Go in the app stores supports only one SDK version at a time. If Expo Go says the project is **incompatible** or asks you to update, update Expo Go from the store. If the store version doesn't support SDK 58 yet, Android users can install the APK instead. See [Troubleshooting](#troubleshooting).

## Build the APK yourself with EAS

Most people should just download the APK from [Releases](https://github.com/ananthshiva/me-tube/releases/latest). Build it yourself if you've changed the code. Expo's free cloud build service (EAS) turns the project into an `.apk` file.

1. Create a free Expo account at **[expo.dev/signup](https://expo.dev/signup)** and confirm your email.
2. In the `me-tube` folder, log in:
   ```bash
   npx eas-cli@latest login
   ```
   Enter your Expo username (or email) and password.
3. Start the build:
   ```bash
   npx eas-cli@latest build -p android --profile preview
   ```
4. Answer the questions:
   - *Would you like to automatically create an EAS project?* → **Yes**. This adds your own `projectId` to `app.json`, which is expected.
   - *Generate a new Android Keystore?* → **Yes**. Expo stores the signing key for you.
5. Wait. The build runs in Expo's cloud and usually takes 10 to 30 minutes on the free plan. You can close the terminal: the build continues, and you can follow it at [expo.dev](https://expo.dev) → your project → **Builds**.
6. When it finishes, the terminal shows a link and a QR code. **Open that link on your phone** and tap **Install** (or download the `.apk`).
7. Android will ask you to allow your browser to **install unknown apps**. Allow it, then tap **Install**. If Play Protect warns about an unknown developer, choose **More details → Install anyway**. That's normal for an app that isn't on the Play Store.
8. Open **me-tube** from your app drawer.

To update the app later: run `git pull` and the same `build` command, then install the new `.apk` over the old one. Your settings and history are kept.


## Publishing a release (maintainers)

`.github/workflows/release-apk.yml` builds the APK on EAS and attaches it to a GitHub Release whenever a tag like `v1.0.0` is pushed. One-time setup:

1. **Link the EAS project:** run `npx eas-cli@latest init` in the project folder and commit the `extra.eas.projectId` (and `owner`) it adds to `app.json`. The project ID isn't secret.
2. **Create the signing key:** run one build by hand, `npx eas-cli@latest build -p android --profile production`, and answer **Yes** to *Generate a new Android Keystore*. EAS stores the keystore, and every later build is signed with it, so users can install updates over the old app. You can attach this first APK to a release by hand.
3. **Add the token:** on [expo.dev](https://expo.dev), open **Account settings → Access tokens → Create token**. In GitHub, go to the repo's **Settings → Secrets and variables → Actions → New repository secret**, name it `EXPO_TOKEN` and paste the token.

To release: bump `version` in `app.json` (and `android.versionCode` if you set one), commit, then:

```bash
git tag v1.0.1
git push origin v1.0.1
```

The workflow waits for the EAS build (usually 10 to 30 minutes on the free plan), then creates the release with `me-tube-v1.0.1.apk` attached. You can also run it from the **Actions** tab with **Run workflow**. Each run uses one of your monthly free EAS builds.

---

# How it works

## Search, queue and library

- **Search tab:** find any video, with filters for *Any length*, *Under 4 min*, *4–20 min* and *Over 20 min*. Each new search uses 1 of your ~100 daily searches, and the tab shows how many are left. Re-running a search within 24 hours (including from **Recent**) is free. **Load more** is another search. **Pasting a YouTube link** plays it straight away without a search.
- **Player:** tapping any video opens a player with YouTube's controls, plus **Like**, **Watch later**, **⏭ Next** and an **Up next** list you can reorder or trim. When a video ends, the next one in the queue starts automatically. Anything you play is added to History and won't show up in your feeds again.
- **Queue anywhere:** **+** on a search result adds it to the queue. **⋯** (in Search, Library, or the feed's side buttons) gives *Play now*, *Play next*, *Add to queue*, *Watch later*, *Add to playlist…* and *Open in YouTube*. The player has a **＋ Playlist** button too.
- **Library tab:** Queue (▶ Play queue, move up/down, remove), Playlists, Watch later (▶ Play all), Liked (from the feed or player) and History (last 100). Everything is stored on the phone.
- **Playlists:** make one with **＋ New playlist** or from *Add to playlist…* on any video. Open a playlist to play it (it goes to the front of the queue, in order), reorder or remove videos, rename it or delete it.
- **✦ Create with prompt:** describe a playlist in plain words, optionally with a length or a number of videos. The agent makes one AI call to plan 1–3 searches, runs them through the Search tab's 24-hour cache (so the same prompt again is free), stops searching once it has enough to choose from, applies the feed's free pre-filter, ranks the best 30 in one AI call and fills the playlist to the time or count you asked for. If the AI is unavailable it falls back to keyword searches (at most two) and keyword ranking, and tells you so.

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
| Expo Go | Free | Needs your computer running `npx expo start`. |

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

To add another AI provider, implement `LLMProvider.complete()` in `src/llm/` and add a case to `createProvider()` in `src/llm/index.ts`.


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

---

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm test` and `npm run typecheck`. Please don't commit API keys, `.env` files or keystores.

## Disclaimer

me-tube is an independent project. It is **not affiliated with, endorsed by, or sponsored by YouTube or Google LLC**, or by Anthropic or OpenAI. YouTube and Gemini are trademarks of Google LLC.

Videos are played through YouTube's official embedded player and fetched with the official YouTube Data API using your own key. By using this app you agree to follow the [YouTube Terms of Service](https://www.youtube.com/t/terms) and the [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service), as well as the terms of whichever AI provider you use. You are responsible for your own API keys, usage and quota.

## License

Copyright (C) 2026 Ananth ([@ananthshiva](https://github.com/ananthshiva))

me-tube is free and open-source software, licensed under the **[GNU Affero General Public License v3.0](LICENSE)** (AGPL-3.0-only). In short:

- You can use, study, change and share it, including commercially.
- If you share a modified version, or run one as a service that people use over a network, you must release your source code under the same license and keep the copyright and license notices.
- It comes with no warranty.

Read the [full license](LICENSE) for the exact terms.

## Credits

Created and maintained by **Ananth** ([@ananthshiva](https://github.com/ananthshiva)).

If you build on me-tube or share it, please credit the original project and link back to https://github.com/ananthshiva/me-tube.
