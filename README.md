# Pulse

A chat app: servers with text and voice channels, DMs, friends, voice and video calls with screen share, profiles with usernames and bios, and a premium tier ("Surge"). Everyone signs in with their Google account.

**To publish it on GitHub and use it with friends, follow [SETUP.md](SETUP.md).** It runs on GitHub Pages with Firebase as the backend, so there's no server to host or pay for.

## Three ways to run it

| Mode | When it's used | Accounts |
|---|---|---|
| **Firebase** | Whenever Firebase config is present, and always in production builds | Real Google accounts only |
| **Demo** (mock) | `npm run dev` with no Firebase config | Made-up local accounts plus seeded demo people. Only exists on your computer. |
| **Your own server** | `VITE_BACKEND=remote` | Whatever your server does ([docs/API.md](docs/API.md)) |

A published build never falls back to the demo. If Firebase isn't configured, it shows setup instructions instead of fake accounts.

## Run it locally

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Without Firebase config this is the demo mode.

**Try it with two people:** open a second tab (a new tab, not "Duplicate tab") and create another account. The two tabs share a database, so you can friend each other, DM, and **call each other with voice/video**. Allow mic and camera when asked.

## One-file version

```bash
npm run build:single
```

This packs the whole app (HTML, styles and all JavaScript) into one self-contained `single-file/index.html`. Upload that one file anywhere that serves web pages, e.g. a GitHub Pages repo. It includes your Firebase settings from `.env.production` as they were when you built it, so rebuild after changing them. It has to be served from a website for Google sign-in to work; double-clicking the file won't.

## What's in it

| | |
|---|---|
| **Auth** | Google sign-in or email + password (Firebase Auth), then onboarding to pick a unique username |
| **Servers** | create, join by invite code or `?invite=<code>` link, icons, text and voice channels, owner settings, kick, leave/delete |
| **Chat** | markdown (bold, italics, code, spoilers, quotes), @mentions with autocomplete, replies, edit/delete, reactions, emoji picker and `:shortcodes:`, file and image uploads (drag & drop, paste), typing indicators, unread and mention badges, infinite scroll |
| **DMs & friends** | friend requests, accept/ignore, block, online/all/pending lists, "Active now" |
| **Calls** | voice channels and 1:1 DM calls with ringing, mute, deafen, camera, screen share, speaking indicators, focus view |
| **Profiles** | display name, username, pronouns, bio, custom status, presence (online/idle/DND/invisible), avatar |
| **PULSE** | A bot in everyone's direct messages that does things for you: sets up servers (with channels and a welcome message), invites friends, starts polls and events, catches you up on a chat, sets channel topics, makes invite links, sends messages and friend requests, kick/ban, status and profile, and reminders. It shows an Approve / Deny card before every step, and acts only as you |
| **Overview** | A third bot in everyone's direct messages: talk about anything or ask questions. Calm and emotionally aware, never pretends to be human. Searches the web (Google Search through Gemini when the Firebase project's plan allows it, otherwise Wikipedia and a news index), checks the weather, and can do everything PULSE can, but only when you ask, with an approval card per step. Sources show under its replies |
| **No emojis from bots** | CARL BOT, PULSE and Overview don't use emojis unless you ask them to (`src/lib/botStyle.ts`) |
| **Pulse app** | Installs as an app (its own window and icon on computers, Home Screen on phones) from the public download page **…/PULSE/download/** (linked on the sign-in screen, no account needed) or **Discover → Download Pulse**. The build copies `index.html` to `download/index.html` for that page. `public/manifest.webmanifest` + `public/sw.js`; icons come from `node scripts/make-icons.mjs`. Phones get a one-pane layout |
| **Discover** | The compass button: get the app, meet the bots, create or join servers, the fun commands, and a link to [asteroid.works](https://asteroid.works) |
| **Polls & events** | `/poll Question? \| a \| b` and `/event Name \| when \| where` post cards people vote / RSVP on by clicking (votes are reactions, one per person) |
| **Notifications** | Desktop notifications for DMs, @mentions, friend requests, calls and PULSE approvals, with a ping. Every unread DM message (and @mention) adds to a red number on the app icon, the tab icon and the tab title, including messages that came while Pulse was closed (counted when you open it), and reading a chat on one device clears it on the others. A card asks the browser for permission; Settings → Notifications picks what alerts you. Works while Pulse is open in any tab |
| **Commands** | Type `/` to see them all. Fun: `/gif`, `/poll`, `/event`, `/trivia`, `/roll` (2 to 50 sides, animated), `/flip` (animated), `/8ball`, `/choose`, `/rps`, `/rate`, `/ship`, `/joke`, `/weather`, `/hug`, `/highfive`, `/wave`, `/me`, `/spoiler`, `/mock`, `/clap`, `/shrug`, `/tableflip`, `/unflip`, `/lenny`. Moderation: `/kick`, `/ban`, `/unban`. Bots: `/pulse`, `/carl`, `/overview` |
| **GIFs** | Uploaded GIFs stay animated; links to GIFs on KLIPY, GIPHY, Tenor and Imgur show as pictures. GIF search (the GIF button and `/gif`) uses [KLIPY](https://partner.klipy.com) and needs a free key in `VITE_KLIPY_KEY` (`.env.production`) |
| **CARL BOT** | A helper bot in everyone's direct messages, powered by Gemini through Firebase AI Logic (no API key in the site's code) |
| **Developer panel** | Surge codes (9–10 characters, with expiry dates, optionally for specific usernames), and private chats that only people with a code made for them can join |
| **Surge (premium)** | 2 tiers; perks: banner, two-colour profile theme, GIF avatar, 4k-char messages, bigger uploads, 1080p60 screen share, badge |
| **Passkey** | Every account gets 20 random letters and numbers (Settings → My Account) that work instead of the password ("Use your passkey" on the sign-in screen). Only the owner can read it. Sign-in works by unlocking the password, which is stored encrypted with the passkey under a hash of the passkey, since Pulse has no server; see `src/lib/passkey.ts` |
| **Lila Bringhurst** | A status only the developer gives out, with one-time codes (Settings → Codes & private chats → Plan: Lila Bringhurst). Red checkmark next to your name, red profile background, red name in chats, optional red app theme, 3,000-character messages, GIF avatar. Rename it in `src/lib/lila.ts` |

## Connecting your own server instead (optional)

Skip this if you use Firebase.

1. Implement [docs/API.md](docs/API.md) (REST and a WebSocket gateway).
2. Create a Google OAuth **Web** client ID. Add `http://localhost:5173` (and your prod URL) to *Authorized JavaScript origins*.
3. Copy `.env.example` to `.env` and set:
   ```
   VITE_BACKEND=remote
   VITE_API_URL=https://api.yourapp.com
   VITE_GATEWAY_URL=wss://api.yourapp.com/gateway
   VITE_GOOGLE_CLIENT_ID=1234.apps.googleusercontent.com
   VITE_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.yourapp.com:3478","username":"…","credential":"…"}]
   ```
4. Restart `npm run dev`.

Setting `VITE_GOOGLE_CLIENT_ID` in mock mode also works. You get the real Google button, and the mock creates the account from the token. The mock doesn't verify the token; your server must.

## Project layout

```
src/
  types.ts                 domain model shared with your server (the schema)
  config.ts                env vars
  api/
    backend.ts             Backend interface: the only thing the UI talks to
    mock/                  in-browser backend (localStorage + BroadcastChannel)
    firebase/FirebaseBackend.ts  Firebase backend (Auth + Firestore + Realtime Database)
    remote/RemoteBackend.ts  REST + WebSocket client for your own server
  state/
    store.ts               zustand store + gateway event reducer
    actions.ts             navigation, sending, loading history, etc.
  calls/CallManager.ts     WebRTC mesh calls, devices, speaking detection
  lib/                     markdown, emoji, premium limits, Google, sounds
  components/              UI
firebase/                  security rules: these are the "server" when using Firebase
.github/workflows/deploy.yml  builds and publishes to GitHub Pages on every push
SETUP.md                   step-by-step: Firebase + GitHub Pages
docs/API.md                contract for your own server (only for VITE_BACKEND=remote)
```

## Customising

- **Premium name/prices/perks**: `src/lib/premium.ts` (`PREMIUM_NAME`, `PLANS`, `limitsFor`).
- **Colours**: CSS variables at the top of `src/styles.css`.
- **Demo seed data**: `src/api/mock/seed.ts`. Reset it in *Settings → Demo Data*.

## Notes

- Calls are peer-to-peer mesh, which suits rooms of up to ~8 people. For bigger rooms swap `CallManager` for an SFU (LiveKit, mediasoup).
- Mic and camera need a secure context: `localhost` or HTTPS.
- The mock stores images as data URLs in localStorage (~5 MB total), so it downscales them. Your server should store originals in object storage.
