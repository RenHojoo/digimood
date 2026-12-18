# DigiMood

A private mood-tracking and journaling app. Pick a mood color for each day, write diary text, and browse everything through a calendar you can zoom from years into months into days. Works as a web app, installable PWA, and Android app. All data stays local on your device.

## Features

- **Day / month / year calendar views** — swipe between views, pinch or click to zoom in and out.
- **Mood entries** — choose a mood color (with a custom label) and write diary text with bold, italic, underline, and text colors.
- **Theming** — custom base / accent / text colors, background image, mood shapes, light/dark mode, and a moon-phase overlay.
- **Backup and restore** — export to JSON, share it, and import it back (legacy `.txt` backups also supported).
- **Offline-first** — entries and settings never leave the device; a service worker makes the web app work with no connection.

## Install

**Android:** download `digimood.apk` from the GitHub repository's _Releases_ page and open it (allow "install from unknown sources" if asked).

**Web:** open <https://renhojoo.github.io/digimood/> and use your browser's "Add to Home Screen" / "Install" prompt.

## Project Structure

One codebase builds all three release targets: the PWA, the sideloaded APK, and the Play Store AAB. There is no separate source per target — `src/` is the app, and each target only packages it differently:

| Folder | Purpose | Used by |
| --- | --- | --- |
| `src/` | All app code (React + TypeScript) | All three targets |
| `public/` | Static web assets copied into every build | PWA (served as-is), APK + AAB (via `cap sync`) |
| `android/` | Capacitor/Gradle Android wrapper | APK + AAB only |
| `.github/workflows/` | CI: one deploy workflow for the PWA, one release workflow for the APK and the Play Store AAB | GitHub Actions |

```
src/                  The app itself — shared by every target
├── app.tsx           Root component: app state, view switching, zoom origin
├── types.ts          Settings, mood, and view types plus defaults
├── store.ts          external store (entries + settings), localStorage persistence, theme → CSS variables
├── utils.ts          Date and color helpers
├── calendar.tsx      Day / month / year view rendering
├── swipe.tsx         Swipe gesture engine, view carousel, vertical track
├── EntryEditor.tsx   Editor for a single day's mood and diary (rich-text logic included)
├── rich-text.tsx     Diary HTML sanitizing / normalizing, legacy color tags, search excerpts
├── data.ts           Entry search / merge helpers, image compression, JSON + .txt backup import/export
├── fonts.ts          Font stack lookup and installed-font detection for the font picker
├── MoodComponents.tsx  Mood shapes (orb / petal / strawberry) and moon phase
├── SettingsDialog.tsx  Settings dialog composing the sections below
├── ThemeSettings.tsx   Theme palette, mood shape, moon phase, preview lines
├── ColorPicker.tsx     HSV color square and hue slider
├── DataManagement.tsx  Export / share / import / delete data
├── Header.tsx        Top bar: date navigation, view switcher, search
├── ui.tsx            Shared Button / IconButton / Modal / ConfirmModal primitives and inline SVG icons
└── styles.css        Global styles and theme variables

public/               PWA installability + offline (manifest, service worker, icon, privacy policy)
android/              Android wrapper required by Capacitor/Gradle as-is
└── app/
    ├── build.gradle              Gradle config: versioning from tag, signing, APK name
    ├── digimood.keystore         Stable signing key — replacing it breaks update installs
    └── src/main/
        ├── AndroidManifest.xml   No permissions declared
        ├── java/                 MainActivity plus the file-export plugin
        └── res/                  Splash, launcher icons, strings, FileProvider paths

.github/workflows/
├── deploy.yml      PWA: push to main → vite build → GitHub Pages
└── build-android.yml   Tag push → signed APK (sideload) and AAB (Play Store) as parallel matrix jobs, both attached to one release
```

## Releasing

The APK and PWA are built automatically by GitHub _Actions_. Tagging a release (for example `git tag v1.0.0 && git push origin v1.0.0`) triggers `build-android.yml`, which compiles the APK and AAB from the same Android project and attaches them to a new GitHub Release. The GitHub Pages site is deployed by `deploy.yml` on every push to `main`. Both workflows can also be run manually from _Actions_ → _"Build Android"_ / _"Deploy to GitHub Pages"_ → _"Run Workflow"_.

The APK (sideload) and AAB (Play Store) are built by one workflow as two parallel jobs (same code, same keystore). One failing does not cancel the other, and the release is attached once both finish; re-run just the failed job from the Actions page.

The tag also sets the Android version: `v1.2.3` becomes version name `1.2.3` and version code `10203`. Always tag the next version when releasing. Android only installs an APK as an update if its version code is at least as high as the installed one.

The APK is signed with the stable keystore committed at `android/app/digimood.keystore` (store password `digimood`). Every release uses the same key, which is what lets a new APK install over a previously installed one without uninstalling first. To sign with a different keystore, pass `RELEASE_STORE_FILE` / `RELEASE_STORE_PASSWORD` / `RELEASE_KEY_ALIAS` / `RELEASE_KEY_PASSWORD` as Gradle properties.

## Building From Source

Requires Node.js (with npm). The web build uses [Vite](https://vitejs.dev); the Android wrapper uses [Capacitor](https://capacitorjs.com).

```bash
npm install        # install dependencies
npm run dev        # dev server
npm run build      # type-check, then production build into dist/
npm run typecheck  # type-check without emitting
npm run sync       # build and copy the web app into the Android project
npm run android    # sync, then open Android Studio
```

## Data & Privacy

- Entries and settings are saved in the browser's localStorage on this device only. There is no account, no server, and no analytics.
- Use _Settings → Data Management_ to export a JSON backup (or share it to another device) and to import backups later. Importing replaces entries with the same date.
- Deleting all data in Settings permanently erases it from the device — export a backup first.
- Privacy Policy: <https://renhojoo.github.io/digimood/privacy.html>