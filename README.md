# Parlor

An unofficial LumaUI client for Discord. Parlor opens Discord's own web client in a calm
[Luma](https://simplyluma.com) window: Luma's materials, the Figtree typeface and Lucide icons, with
notifications, an unread badge and a tray entry. It follows your system's light and dark appearance
and becomes a one-column phone layout on small screens.

> [!WARNING]
> **Use Parlor at your own risk.** Parlor is not made by, affiliated with or endorsed by Discord Inc.
> Discord's Terms of Service do not allow third-party clients or modifications to Discord's client,
> and Discord discourages them. Parlor is one: it shows Discord's real web client, but restyled and in
> a window Discord didn't make. We chose the most conservative approach we could (see
> [How it works](#how-it-works)), but that doesn't make it permitted. Discord could limit or close an
> account that uses it. If that risk isn't acceptable to you, use Discord's official apps.

<p align="center">
  <img src="screenshots/desktop-1.png" width="100%" alt="A server channel with the member list, in LumaUI's dark style">
</p>
<p align="center">
  <img src="screenshots/desktop-2.png" width="100%" alt="A development channel with a code block, a bot post and replies">
</p>
<p align="center">
  <img src="screenshots/phone-1.png" width="36%" alt="A server's channels on a phone">
  &nbsp;
  <img src="screenshots/phone-2.png" width="36%" alt="A conversation on a phone">
</p>

<sub>Screenshots show a made-up community. Credits for everything in them: <code>screenshots/CREDITS.txt</code>.</sub>

## How it works

Parlor is close to a browser tab with a userstyle, and it stays deliberately small:

- It loads `https://discord.com/app` exactly as Discord serves it. Nothing runs inside Discord's page:
  no preload, no injected script, no request interception, no rewritten traffic.
- The look is a stylesheet inserted through Chromium's user-stylesheet hook, the same mechanism a
  userstyle extension uses. It can change how things look, not what is sent to Discord.
- The window chrome (title row, Back on a phone, the share tray) is Parlor's own page, laid over
  Discord's top bar.
- You sign in on Discord's own login page or with its QR code. Parlor never sees, stores or handles
  your token.
- No plugins, no API use, no automation, no message logging and no telemetry blocking. The only
  change to requests is a plain Chrome User-Agent without Electron's tokens.

## Install

- **Luma:** install Parlor from Depot.
- **Any Linux distribution:** download the Flatpak bundle for your architecture (x86_64 or aarch64)
  from [Releases](https://github.com/nmcmil/Parlor/releases), then:

  ```sh
  flatpak install --user parlor-0.7.0-x86_64.flatpak
  ```

  It needs the Flathub remote for its runtime (`org.freedesktop.Platform` 25.08 and the Electron
  BaseApp).

## Build

```sh
npm ci
node tools/build-skin.mjs                 # skin-src/ -> src/skin/ (fonts and icons baked in)
ASAR_ONLY=1 node tools/pack.mjs           # dist/app.asar: src/ and three icons, nothing else
flatpak-builder --user --install-deps-from=flathub --force-clean build-dir flatpak/com.simplyluma.Parlor.yml
```

`npm start` runs it from the tree. The skin lives in `skin-src/`: `%name` placeholders expand to
Discord's class names (`skin-src/selectors.json`, `skin-src/classes.json`), so a Discord update that
renames classes usually means refreshing those lists, not rewriting rules.

## Thanks

Parlor stands on other people's work, and we're grateful for it:

- **[Vesktop](https://github.com/Vencord/Vesktop)** showed the way. Parlor's shape is Vesktop's idea
  (a thin Electron shell that gives Discord's web client proper desktop features), and its tray,
  notifications, unread badge, screen sharing over PipeWire and plain Chrome User-Agent follow
  Vesktop's lead. Parlor leaves out Vencord, so that nothing modifies Discord's page, and it shares
  no code with Vesktop, but it wouldn't exist without it. If you want plugins and themes, use Vesktop.
- **[Electron](https://www.electronjs.org)** and **[Chromium](https://www.chromium.org)**, which run
  Parlor.
- **[Discord](https://discord.com)**, whose web client is what you see inside the window.
- **[Lucide](https://lucide.dev)** for the icons (ISC).
- **[Figtree](https://github.com/erikdkennedy/figtree)** by Erik Kennedy for the typeface (SIL OFL 1.1,
  `assets/OFL.txt`).
- **[Flathub](https://flathub.org)**'s Electron BaseApp and **[zypak](https://github.com/refi64/zypak)**,
  which let Electron run sandboxed in a Flatpak.
- **LumaUI**, Luma's design system: the tokens, materials and layout rules the skin is built from.

## License

GPL-3.0-or-later (`LICENSE`). Figtree is under the SIL Open Font License 1.1 and Lucide under ISC.
Discord is a trademark of Discord Inc.; Parlor is an independent project and uses the name only to
say what it works with.
