# Mobile app

The viewer app for Android and iOS (Flutter 3.38, Dart 3.10, Riverpod, go_router). The web target only exists to look at screens during development; the public web app is `apps/web`.

The product name, colours, types, API models and the route table are generated from `packages/`. Do not edit anything in `lib/generated/`.

## Commands

Run them in `apps/mobile`. The generator needs the packages of the workspace root (`npm install` there).

| Command | What it does |
|---|---|
| `node tool/generate.mjs` | Writes `lib/generated/`, the fonts and the native brand files from `packages/contracts`, `packages/design-tokens` and `brand/`. Run it after any of them changed. |
| `node tool/generate.mjs --check` | Changes nothing and fails when a generated file is out of date. For CI. |
| `node tool/copy_icons.mjs` | Copies the app icon from `brand/final/app-icon`. |
| `dart format lib test` | Line length is 110. |
| `flutter analyze` | Must report nothing. |
| `flutter test --concurrency=2` | Unit, widget and native configuration tests. No server needed. |

## Running

There are two flavours. `dev` is the default, installs beside the real app, and shows the kit at `/dev/kit`.

| | `dev` | `prod` |
|---|---|---|
| Application id | `com.dastovia.app.dev` | `com.dastovia.app` |
| API | `http://10.0.2.2:4000` (Android emulator), `http://localhost:4000` (others) | `API_BASE_URL` is required and must be https |
| Plain http | Only to this computer | Never |

```sh
flutter run                                                          # emulator
adb reverse tcp:4000 tcp:4000                                        # Android phone on a cable, then:
flutter run --dart-define=API_BASE_URL=http://localhost:4000
flutter build appbundle --flavor prod --dart-define=API_BASE_URL=https://<api host>
```

- **Signing.** Put `storeFile`, `storePassword`, `keyAlias` and `keyPassword` of the upload key into `android/key.properties` (ignored by git). Without it a production release is unsigned.
- **Links.** `APP_LINK_HOST=<host>` in the environment makes Android open https links of that host in the app. The site has to serve `/.well-known/assetlinks.json`. Without it no link is claimed. iOS needs the Associated Domains capability and an `apple-app-site-association` file once the domain is decided.
- **iOS.** Build on a Mac with the schemes `dev` and `prod`. The project was prepared on Windows and has not been compiled yet. A team has to be chosen in Xcode.

## Looking at screens without a phone

```sh
flutter build web --no-web-resources-cdn
node tool/preview.mjs                                  # http://127.0.0.1:8123/#/dev/kit
node tool/preview.mjs --shots build/shots --only money,player
```

`--shots` takes pictures of every page of the kit in Chrome, in English, Russian, Kyrgyz and Arabic. To see the player with real video, pass a folder of mp4 files with `--media` and build with `--dart-define=GALLERY_VIDEOS=http://127.0.0.1:8123/media/0.mp4,http://127.0.0.1:8123/media/1.mp4`.

A browser gets no session from the API in this app (tokens are for phones), so pages with account data only work on a device.

## Where things are

| Path | What |
|---|---|
| `lib/app` | Start, environment, providers, error handling |
| `lib/core` | API client, session, secure storage, language, connection, progress queue |
| `lib/router` | Pages, guards, deep links, the shell with tab bar or rail |
| `lib/player` | Vertical feed with at most three players, playback sessions |
| `lib/ui` | The kit of `docs/design/COMPONENTS.md`, as `App*` |
| `lib/features` | Screens |
| `lib/dev` | The kit page. Its content is marked "Sample" and never part of a production build's routes |
| `lib/l10n` | Messages in 15 languages, see its README |

## Adding a screen

1. Use the generated call (`api.…` in `lib/generated/api.g.dart`) and model. The client adds the token, refreshes it once, retries only what is safe and turns every failure into an `ApiException`; show it with `errorText`.
2. Register the route in `AppPages.current` (`lib/router/app_pages.dart`) when the screen works with the API. An area appears in the tab bar with its first page; a link to a page that does not exist opens "This page isn't available".
3. The app never decides access, prices or balances. It shows what `GET /episodes/:id/access` and the wallet answer.
4. Add the messages to `app_en.arb` and `app_ru.arb`, and the states of the screen (loading, empty, error, offline) to a widget test.
