# Saaj Web preview

Start the site from this directory with Python 3.

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open [Saaj](http://127.0.0.1:4173/). Keep the same host and port to revisit this browser’s library. The site uses native JavaScript modules, Web Audio, workers, IndexedDB and locally bundled samples. It needs HTTP on localhost or HTTPS on a host. Opening the HTML directly from the filesystem will prevent parts of the app from loading.

[Desktop](Previews/player1400.png) · [Phone](Previews/player390.png) · [Landscape keyboard](Previews/player844.png)

## Try it

- Press play on the Raag Yaman study. Its known score demonstrates the learning controls. Import your own file through **Add** to test automatic analysis.
- Use **Audio**, **Both** or **Guide keys** in the persistent player. Click the elapsed time for a precise seek. Use the waveform for scrubbing. Tap **Sa** for transposition or correction of the original scale.
- **Parts** estimates four groups in the browser or five parts on the Mac engine. Select a melody source independently of the audible mix. Parts are recalculated each session.
- Try **Hear phrase** or tap keys while paused. The pencil lets you edit an octave or play replacements in the existing rhythm. Select a taal and mark sam if the estimate is missing or wrong.
- In **Tabla**, tap a bol to hear it or a division to loop it. The exercise controls include take turns and tap sam. Patterns created here stay in this browser.
- In **Library**, manage recordings, favourites and original files. Keep your own backup. Clearing site data or losing the browser profile can erase local work.

## Importing a phone video

Choose **Add → Choose audio or video**. Saaj reads the soundtrack locally before analysis. A browser can often read the sound even if it cannot display the video. For recordings with separate app and microphone tracks, Saaj tries another track if the primary track is silent or cannot be decoded. A missing soundtrack, an incomplete download or an unsupported audio codec can still prevent import. See [the importer](media-file.js) and [engine options](Checks/Engines.md).

With FFmpeg and Playwright installed, run `node Checks/MediaPlayback.mjs webkit http://127.0.0.1:4173/` against the static site. Repeat with `chromium` (uses installed Chrome) and `firefox`. This generates local test recordings and checks phone video formats, delayed playback, failed imports during analysis, rapid file changes and playback after reload.

## Scope

The static player runs [Basic Pitch](Checks/BasicPitch.md) in a browser worker using the same instrument weights as the iPhone. It combines this with local signal processing for voice, rhythm, scale and four estimated groups. The optional Mac host adds the native lesson, separation and rhythm code. Open the Guide keys settings to see which engine prepared the current notes. The player warns when it falls back. See [engine checks and limits](Checks/Engines.md).

The player keeps a separate browser library. Saved iPhone takes, background preparation and iPhone storage are independent. Long recordings can exceed the browser’s memory budget, particularly during separation. Keep the page open.

Recording needs browser permission. Shared audio depends on the browser exposing an audio track, typically from a selected desktop tab. Microphone and shared capture can stop if the browser suspends the page. Direct media links need HTTPS, a supported format and permission from the file host. A YouTube or SoundCloud watch page is not an audio file.

## Optional shared engine

On a Mac with Xcode, Python 3.9+ and the iOS Git LFS models, run the following from the web checkout.

```sh
python3 Checks/StudioHost.py --ios /path/to/Saaj-iOS --port 4283
```

Open [the local preview](http://127.0.0.1:4283/). Import a recording to test analysis. This compiles the iPhone project’s Swift files for macOS and runs the models on the Mac. Pass `--engine /path/to/saaj-engine` to reuse a binary built with the matching iOS checkout. The host listens only on loopback. No public service is configured. The static site makes no connection to a private host.

For singing, the host can review Playable notes with FTANet-Carnatic and a separately supplied RMVPE model. Check the iOS checkout’s `Checks/PitchReview.md` for the measurements and restrictions on distributing the weights. The Guide keys dialog shows which models ran. The [standalone player](Checks/Engines.md) uses local Basic Pitch evidence to catch repeated octave doubling.

The Mac preview passes PCM audio to the local engine. A separate HTTPS deployment requires its own authenticated reverse proxy, retention and capacity controls and an exact `--origin https://your-host` with the original Host and Origin headers preserved. Disable request and response buffering and body logging. The Python preview server does not provide authentication. The web player asks before sending audio to a remote host. The approval covers the open recording and its selected parts and expires on track change or reload. The engine removes temporary working files at request completion. Check for leftovers after abnormal termination.

## Before publication

The contact details are centralised in [theme.js](theme.js). Review [privacy](privacy.html), [terms](terms.html), operator details, logging, retention, hosting arrangements and [credits](credits.html) before launch. Run `python3 Checks/PackageWeb.py` from this directory. Deploy the extracted contents of `dist/Saaj-Web.zip` over HTTPS with JavaScript, WebAssembly and WAV MIME types enabled. Keep the repository metadata, tests and scripts off the public server. Keep the assets, attribution files and vendor licences. The static package works independently of the Mac host.

## Development checks

[Sa tracking in 0.55](Checks/Detection55.md) covers changing scale, manual markers and playback tests.

[Detection in 0.54](Checks/Detection54.md) compares short phrases, slow counts, tempo changes and whole performances.

[Detection in 0.53](Checks/Detection53.md) explains the new octave and taal checks, their measured gains and the remaining errors.

Use Node 22.18 or newer from this directory in the source tree.

```sh
node analysis-test.mjs
node analysis-scale-test.mjs
node analysis-register-test.mjs
node analysis-clock-test.mjs
node beat-guide-test.mjs
node lesson-test.mjs
node keys-test.mjs
node tabla-test.mjs
```

The optional real-audio test takes a mono Float32 11,025 Hz PCM file and a reference CSV as arguments to analysis-test.mjs. See [the evaluation notes](Checks/Octaves52.md). Run the cross-browser flow with the local server running, Playwright 1.60, Chrome and the matching WebKit and Firefox browser binaries installed.

```sh
node Checks/WebPractice.mjs chromium
node Checks/WebPractice.mjs webkit
node Checks/WebPractice.mjs firefox
```

## Optional asset updates

The sample banks, catalogue and demo are checked in. Running the website and checks requires no iOS checkout. To regenerate them, point `VISMAAD_IOS_ROOT` to the separate iOS repository. The tabla export needs Swift and the Yaman study uses NumPy and SciPy.

```sh
export VISMAAD_IOS_ROOT=/path/to/ios-checkout
python3 tabla-export.py
python3 Checks/WebStudy.py
```

**Playable** brings uncertain octave jumps closer while keeping well-supported leaps. The recording stays in tune. Select **Full range** for the same melody in its detected octaves. See [the overlap tests](Checks/Detection57.md), [intonation and octave checks](Checks/Detection58.md) and [phrase and accompaniment results](Checks/Detection59.md).
