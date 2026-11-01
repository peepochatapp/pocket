# Peepochat Pocket

An Android companion to [Peepochat](https://chat.rcw.lol): chat in several Twitch channels at once, switching between them from a Discord-style sidebar.

## Features

- Swipe right on chat or tap the menu button to open the channel sidebar. Long-press an icon and drag to reorder, or long-press and release for channel options.
- Unread dots, red mention badges, and LIVE tags on sidebar icons.
- 7TV, BTTV, and FFZ emotes, with 7TV zero-width overlays. Twitch badges and username colors adjusted for contrast, same as Peepochat.
- Recent chat history from [recent-messages.robotty.de](https://recent-messages.robotty.de), so channels aren't empty when you open them.
- Chat pauses when you scroll up and shows how many new messages arrived.
- Adding a channel lists the channels you follow, live ones first, and you can still add any channel by name.
- Long-press a message to reply, mention the sender, or copy the text. The emote picker covers your Twitch emotes plus channel and global third-party emotes.
- The composer completes `/commands` (with usage hints) and `@mentions` (your nicknames first). Emotes matching the word you're typing show as quick suggestions, and typing `:` opens a full scrollable list. Twitch chat commands like `/timeout`, `/slow`, `/announce` and `/user` work as in Peepochat.
- Moderators can switch chat modes from the sword button in the composer. Chat says which modes a room is in when you join and whenever they change.
- If Twitch refuses a message (slow mode, timeouts, duplicates), the reason appears above the composer and the message is put back so you can resend it.

## Setup

Pocket signs in with Peepochat's Twitch application, so there's no Twitch app or client ID to set up. Twitch only redirects to HTTPS URLs, so it sends the login to [Peepochat](https://chat.rcw.lol), which hands it back to Pocket through the `peepochat://oauth` link. These tokens can't be refreshed, so you'll be asked to sign in again when one expires.

To sign in through a different Peepochat instance (a canary deploy, or your dev server), copy `.env.example` to `.env` and set `EXPO_PUBLIC_PEEPOCHAT_URL`. That URL has to be registered as a redirect URL on Peepochat's Twitch app. For a local dev server, `adb reverse tcp:5173 tcp:5173` lets the phone reach `http://localhost:5173`, which Twitch allows.

Install and run:

```bash
npm install
npx expo run:android   # development build
```

`npm run typecheck` runs TypeScript.

## Layout

| Path | What it holds |
| --- | --- |
| `src/lib/chat/chat-store.ts` | The chat engine. It owns the Twitch IRC connections, batches incoming messages every 100 ms, tokenizes them once, and tracks unread, mention, and live state. Components subscribe per channel through `useSyncExternalStore`, so only the visible chat re-renders. |
| `src/lib/chat/message-tokens.ts` | Splits messages into words, emotes, mentions, and links. |
| `src/lib/emotes/emotes.ts` | 7TV, BTTV, and FFZ loaders, using Peepochat's provider priority. |
| `src/lib/twitch/` | IRC client ported from Peepochat, Helix API calls, Twitch login through Peepochat, and recent messages. |
| `src/components/chrome/` | Top bar, channel rail, add-channel sheet, and the app shell with the sidebar gesture. |
| `src/components/chat/` | Inverted message list, message rows, composer, and emote picker. |
| `src/constants/theme.ts` | Colors converted from Peepochat's purple OKLCH palette. |
