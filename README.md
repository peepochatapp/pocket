# Peepochat Pocket

An Android companion to [Peepochat](https://peepo.chat): chat in several Twitch channels at once, switching between them from a Discord-style sidebar.

## Features

- Swipe right on chat or tap the menu button to open the channel sidebar. Long-press an icon and drag to reorder, or long-press and release for channel options.
- Unread dots, red mention badges, and LIVE tags on sidebar icons.
- 7TV, BTTV, and FFZ emotes, with 7TV zero-width overlays. Twitch badges and username colors adjusted for contrast, same as Peepochat.
- Recent chat history from [recent-messages.robotty.de](https://recent-messages.robotty.de), so channels aren't empty when you open them.
- Chat pauses when you scroll up and shows how many new messages arrived.
- Adding a channel lists the channels you follow, live ones first, and you can still add any channel by name.
- Long-press a message to reply, mention the sender, or copy the text. The emote picker covers your Twitch emotes plus channel and global third-party emotes.

## Setup

1. Create an application in the [Twitch Developer Console](https://dev.twitch.tv/console) and enable **Device Code Grant** for it.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_TWITCH_CLIENT_ID`.
3. Install and run:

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
| `src/lib/twitch/` | IRC client ported from Peepochat, Helix API calls, OAuth device flow with token refresh, and recent messages. |
| `src/components/chrome/` | Top bar, channel rail, add-channel sheet, and the app shell with the sidebar gesture. |
| `src/components/chat/` | Inverted message list, message rows, composer, and emote picker. |
| `src/constants/theme.ts` | Colors converted from Peepochat's purple OKLCH palette. |
