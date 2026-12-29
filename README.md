<div align="center">

![Social Banner](.github/assets/social-banner.png)

# Peepochat Pocket

[Peepochat](https://github.com/rcwowo/peepochat), but it fits in your pocket. A stylish and powerful open-source Twitch chat client for Android.

</div>

## About this repo.

This is the mobile companion to [Peepochat](https://chat.rcw.lol). It lets you chat in a bunch of Twitch channels at once and hop between them from a Discord-style sidebar, with the same pings, emotes, and moderation tools you're used to from the browser version, rebuilt for touch.

- **Channels in a sidebar** - swipe right to open the sidebar. Where unread dots, mention badges, and LIVE tags tell you where to look next.
- **Two chats side by side** - on foldables, tablets, and bigger displays, long press a channel in the sidebar to split it with the one you have open.
- **Pings and notifications** - mentions and streams show up both in the notification center and as push notifications while Peepochat Pocket is connected in the background.
- **All the emotes, and more** - 7TV, BetterTTV, and FrankerFaceZ, along with reply threads, message searching, and moderation tools like AutoMod review and chat modes.
- **Bring your setup with you** - create and restore backups directly from in the app, or bring your existing one from [Peepochat](https://chat.rcw.lol) to carry all your settings over.

## Where do I get it?

Currently, the app is only available through closed alpha testing. Once it has reached a point where I think it would be good to release it, it will be available on the Play Store.

If you are interested in joining the closed alpha, follow the steps below:

1. [Join the Google Group](https://groups.google.com/g/peepochat).
2. Once accepted, you should be able to join the playtest via the link in the description of the group.
3. You should be able to download and access Peepochat Pocket from your device.

**Please** make sure that you forward any feedback or bugs you run into by either creating an [issue here](https://github.com/peepochatapp/pocket/issues/new), or by [contacting me](https://rcw.lol).

## How do I run this?

This project is built with [Expo](https://expo.dev) + React Native + TypeScript. Make sure you have both Node, the Android SDK or Android Studio installed, as well as either a phone with USB debugging turned on or an emulator.

Unlike Peepochat itself, you don't need to make your own Twitch app. Peepochat Pocket signs in via a callback in Peepochat, so it should work right out of the box. I highly recommend creating your own instance of Peepochat, though.

```sh
# Clone the repo
git clone https://github.com/peepochatapp/pocket

# Install dependencies
cd pocket && npm install

# Build and run the development app on your phone
npm run android
```

During development, the app will install as **Pocket Dev** (`lol.rcw.peepochat.dev`), so it sits next to the regular Peepochat Pocket instead of replacing it. Once it's installed, `npm start` is all you need until native code or config changes. Make sure you select the correct app when signing in if you have them both installed.

To sign in through a different Peepochat instance, like your own dev server, copy `.env.example` to `.env` and set `EXPO_PUBLIC_PEEPOCHAT_URL`. That URL has to be registered as a redirect URL on Peepochat's Twitch app.

## How do I build this?

If you just want the app on your phone without the dev server, you can build a release version locally:

```sh
# Build and install a release version on your connected phone
npm run android:release
```

Or, if you have an [EAS](https://expo.dev/eas) account, you can build an APK in the cloud and install it from the link it gives you:

```sh
# Install the EAS CLI and log in
npm install -g eas-cli && eas login

# Build a standalone APK
eas build --platform android --profile preview
```

## Responsible disclosure!

Some assistance from LLM-models **have been used** in the process of this project. I have been [very vocal](https://tv.rcw.lol/watch/8650bd18-85da-4374-b54f-a470ac1752fe/?t=6178/) about the use of AI as a tool instead of being a replacement for human creativity. I also think that is my responsibility to disclose when these tools were used to help create a project.
