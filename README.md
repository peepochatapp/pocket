# Peepochat Pocket

An Android companion to [Peepochat](https://chat.rcw.lol): chat in several Twitch channels at once, switching between them from a Discord-style sidebar.

## Features

- Swipe right on chat or tap the menu button to open the channel sidebar. Long-press an icon and drag to reorder, or long-press and release for channel options. Removing a channel can be undone for a few seconds.
- Unread dots, red mention badges, and LIVE tags on sidebar icons. A red dot on the menu button means someone pinged you in another channel.
- The bell opens the notification center: Pings and Live tabs, built for touch. Swipe a notification left to mark it read, right to delete it, or hold one to select several. Deleting shows an Undo button near the bottom of the screen; swipe it down or aside to dismiss it. Pings found in chat history show up in the ping list, already read.
- Android notifications for pings and go-lives while Pocket is in the background (Settings → Notifications, where they can be turned off entirely; if Android is blocking them, that page links to the system settings). Tapping one opens that channel. Opening a channel clears its notifications. Channels can turn live notifications on or off from their sidebar menu.
- With the sidebar open, the top bar switches to the Peepochat wordmark and a settings button. Log out is at the top of Settings.
- 7TV, BTTV, and FFZ emotes, with 7TV zero-width overlays. Twitch badges and username colors adjusted for contrast, same as Peepochat.
- Stays connected in the background (Settings → Performance & battery, on by default). A silent notification shows while it runs; dismissing it doesn't disconnect. Its Stop button turns background mode off until you next open Pocket. Swiping Pocket away in recents quits it fully.
- Coming back shows chat straight from memory, checks the connection with a PING, and reconnects if Twitch doesn't answer within 10 seconds. Messages you send while it reconnects go out once it's back.
- Each channel's recent chat is saved on the phone, so if Android closes Pocket, chat shows again on the next launch before anything loads.
- Recent chat history from [recent-messages.robotty.de](https://recent-messages.robotty.de), so channels aren't empty when you open them, and to fill in messages missed while disconnected. It's optional: Pocket only adds messages it doesn't already have.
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
| `src/lib/chat/chat-store.ts` | The chat engine. It owns the Twitch IRC connections, batches incoming messages every 100 ms, tokenizes them once, and tracks unread, mention, and live state. Components subscribe per channel through `useSyncExternalStore`, so only the visible chat re-renders. In the background it keeps reading chat and spotting mentions but skips tokenizing and re-rendering until the app comes back. |
| `src/lib/chat/chat-events.ts` | Typed `mention`, `live` (offline to live), and `read` events from the chat store. |
| `src/lib/notifications/` | The notification center store (ported from Peepochat, saved on the phone), and the `peepochat://open?channel=` link that notification taps open. |
| `src/hooks/chat/use-notifications.ts` | Turns chat events into notification center entries and Android notifications. |
| `src/lib/chat/chat-cache.ts` | Saves each channel's recent chat to the phone and loads it on cold start. |
| `src/hooks/chat/` | `useChatSession` keeps the store in sync with settings; `useBackgroundConnection` runs the background service; `useNotifications` handles notifications. All are mounted at the app root, so Android recreating the screen doesn't drop the connections. |
| `modules/background-connection/` | Local Expo module (Kotlin): a `remoteMessaging` foreground service that keeps the process alive and sends JS a tick every 15 s, since React Native pauses JS timers in the background. Also posts ping and live notifications, and has notification-permission helpers. |
| `src/lib/net/http.ts` | JSON requests over XMLHttpRequest. React Native's `fetch` waits on a JS timer to resolve, so it stalls in the background; these don't. |
| `src/lib/chat/message-tokens.ts` | Splits messages into words, emotes, mentions, and links. |
| `src/lib/emotes/emotes.ts` | 7TV, BTTV, and FFZ loaders, using Peepochat's provider priority. |
| `src/lib/twitch/` | IRC client ported from Peepochat, Helix API calls, Twitch login through Peepochat, and recent messages. |
| `src/components/chrome/` | Top bar, channel rail, add-channel sheet, and the app shell with the sidebar gesture. |
| `src/components/notifications/` | The notification center screen. |
| `src/components/chat/` | Inverted message list, message rows, composer, and emote picker. |
| `src/constants/theme.ts` | Colors converted from Peepochat's purple OKLCH palette. |
