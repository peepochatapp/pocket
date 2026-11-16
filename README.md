<div align="center">

![Peepochat](assets/images/wordmark.png)

# Peepochat Pocket

[Peepochat](https://github.com/rcwowo/peepochat), but it fits in your pocket. A Twitch chat client for Android.

</div>

## About this repo.

This is the mobile companion to [Peepochat](https://chat.rcw.lol). It lets you chat in a bunch of Twitch channels at once and hop between them from a Discord-style sidebar, with the same pings, emotes, and moderation tools you're used to from the browser version, rebuilt for touch.

- **Channels in a sidebar** - swipe right on chat to open the channel rail, where unread dots, mention badges, and LIVE tags tell you where to look next.
- **Pings and notifications** - mentions and go-lives show up in the notification center, and as Android notifications while Pocket stays connected in the background.
- **All the emotes** - 7TV, BetterTTV, and FrankerFaceZ, along with reply threads, message search, and moderation tools like AutoMod review and chat modes.
- **Bring your setup with you** - restore a backup from Peepochat or Pocket during setup, so your channels and settings come along. Your Twitch sign-in is never included in a backup.

> [!NOTE]
> Pocket is Android only for now, and it hasn't been published to any app store yet. You'll need to build it yourself.

## How do I run this?

This project is built with [Expo](https://expo.dev) + React Native + TypeScript. Make sure you have Node and the Android SDK (or Android Studio) installed, plus a phone with USB debugging turned on or an emulator.

Unlike Peepochat, you don't need to make your own Twitch app. Pocket signs in through Peepochat's, so it works right out of the box.

```sh
# Clone the repo
git clone https://github.com/rcwowo/peepochat-pocket

# Install dependencies
cd peepochat-pocket && npm install

# Build and run the development app on your phone
npm run android
```

The development app installs as **Pocket Dev** (`lol.rcw.peepochat.dev`), so it sits next to the regular Peepochat Pocket instead of replacing it. Once it's installed, `npm start` is all you need until native code or config changes. Both apps answer `peepochat://` links, so Android may ask which one to open when you sign in.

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
