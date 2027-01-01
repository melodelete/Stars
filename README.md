# Stars (WIP)

A local music desktop player in Tauri.

## Running

```bash
# Install dependencies
npm install
# Dev server for testing
npm run tauri dev
# Build/Release for your running OS
npm run tauri build
```

## Troubleshooting

- **Stars is damaged and can't be opened (MacOS):**

```bash
# in your terminal!
xattr -cr /Applications/Stars.app
```

## Stack

| Layer      | Tech                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| Framework  | Tauri v2                                                                                              |
| Frontend   | React 19, TypeScript 6, Vite 6, Tailwind CSS 4                                                        |
| UI         | Lucide React, Framer Motion, Sonner                                                                   |
| Audio      | Symphonia 0.6 (decode) → Rubato 0.14 (resample) → CPAL 0.15 / native CoreAudio, ALSA, Windows outputs |
| DSP        | rustfft                                                                                               |
| State      | Zustand 5                                                                                             |
| Routing    | React Router DOM 7                                                                                    |
| Database   | SQLite via rusqlite                                                                                   |
| Metadata   | Lofty 0.22 , ID3, image                                                                               |
| Networking | reqwest, qrcode, keyring, playwire, sysinfo                                                           |

## Layout

```
src/                    Frontend (React)
  main.tsx              # React entry point
  App.tsx               # App shell, titlebar, sidebar, routes, overlays
  index.css             # Global layout, component, and animation styles
  assets/               # Static frontend assets
  constants/            # Keyboard shortcut defaults and metadata
  types/                # Shared TS types (audio, visualizer, keybinds, mini player)
  hooks/                # Audio events, media session, listening history, accents, hotkeys
  lib/                  # queue/EQ/lyrics, pickers, animations
  pages/                # Home, Library, Playlists, Stats, Equalizer, Graph, Settings
  components/
    player/             # Player bar, fullscreen, lyrics, devices, visualizers
    analyzer/           # Analyzer rack, scope canvas, scope pop-out
    home/               # Greeting card, shelves, expandable grid, media cards/artwork
    playlists/          # Smart/dynamic playlist rules editor
    settings/           # Custom keybind settings
    metadata/           # Metadata editor modal
    mini/               # Mini player and backdrop visualizer
    TrackRow.tsx        # Track row, context menu, playlist picker
  stores/               # audio/playback, visualizer, theme, graph, integrity,
  styles/               # Analyzer, mini-player, and theme layers
src-tauri/              # Backend
  icons/                # Application icons
  src/main.rs           # Desktop entry point
  src/lib.rs            # Shared Tauri app setup
  src/audio/            # Playback engine
    decoder.rs          # Audio decoder thread (Symphonia -> Rubato -> output)
    decoder/            # DSP pipeline, crossfade, native processing, format handling
    dsp/                # EQ, spatial, normalization/limiter, analyzer/visualizers
    output/             # Native CoreAudio, ALSA, and Windows output backends
    engine.rs           # AudioEngine Tauri commands
    state.rs            # Shared playback state & events
  src/commands.rs       # Tauri commands (library, media servers, etc.)
  src/library.rs        # Library scan, metadata, playlists, listening stats, SQLite
  src/tags.rs           # ID3/FLAC/OGG tag reading & writing
  src/integrity.rs      # FLAC integrity checks
  src/media.rs          # OS media session integration
  src/playlist_import.rs # Playlist file import
  src/app_paths.rs      # App data/cache paths + legacy migration
  src/network/          # Discord RPC, phone remote pages, media servers, LAN, scrobbling
package.json            # Scripts & dependencies
```

## Current Features

- **Time Tracking**
- **Audio Visualizers/Scopes**
- **Bit-Perfect Playback (Experimental)**
- **Exclusive DSP Playback**
- **Ratings**
- **Queue**
- **Lyrics**
- **Equalizer**
- **Fullscreen**
- **Mini Player**
- **Integrity Check**
- **Spatial Audio (untested)**
- **Crossfade**
- **Multichannel**
- **Normalization**
- **Stereo Upmix**
- **Discord RPC**
- **Sleep Timer**
- **Media Server Support (untested)**
- **Smart Playlists**
- **Library Graph**
- **Keybinds**
- **Metadata Editor**
- **Phone Remote**

## To-Do

- **Add Widgets to README**
- **Add Performance stats to README**
- **App Demo**
- **TUI(R)**

## License

Stars is licensed under GPL-3.0-only. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Credits

Based on [Astra](https://github.com/Boof2015/astra) by Boof2015.

## AI Declaration

AI Was used to optimize code, and assist in audio playback
