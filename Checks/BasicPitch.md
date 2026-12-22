# Local instrument model

The browser runs Spotify Basic Pitch in a module worker at 22,050 Hz. The weights come directly from the iPhone project's BasicPitch.mlmodelc bundle. No training, remote inference or external model host is involved in this step. [Model credits and licence](../vendor/basic-pitch/LICENSE.txt).

[BasicPitch.c](BasicPitch.c) implements this specific graph. It computes nine octaves of constant-Q features, harmonic stacks, contours, sustained pitches and attacks. Each prediction reads 43,844 samples. The decoder keeps 142 of the 172 frames, with 15 frames of context on either side. The exact stride of 142 × 256 samples keeps note times aligned across long recordings.

[basic-pitch.js](../basic-pitch.js) follows the native instrument decoder's rules for repeated attacks, fading drum rings, octave collisions and simultaneous notes. It returns all sounding notes and a separate candidate lead line. The web player can use these as evidence alongside its existing pitch tracker. A match at the instrument stage does not guarantee that the integrated melody, separation, taal or sam will agree with the iPhone.

## Reproduce the checks

From the web repository, run the first command for an offline Node check. The second uses the same Playwright browsers as WebPractice and also runs the native iPhone instrument code on macOS. It requires Xcode command-line tools and the iOS checkout with its Git LFS files available.

```sh
node Checks/BasicPitch.mjs
node Checks/BasicPitch.mjs --ios=/path/to/Saaj-iOS chromium webkit firefox
```

The test reads the raw 40-second Yaman WAV. It bypasses the embedded demonstration score. It also checks a held C major triad crossing multiple model windows, silence, an empty input, monotonic progress and identical SIMD and scalar decoding.

| Check | Local result |
| --- | --- |
| Core ML and WebAssembly pitch and onset probabilities | 756,800 values across 25 windows |
| Mean absolute difference | 0.00000525 |
| Largest absolute difference | 0.000990 |
| Polyphonic notes | 188 of 188 matched |
| Lead notes | 77 of 77 matched |
| Browser workers | Chrome, WebKit and Firefox matched Node |

A note match requires the same MIDI key, attack and release rounded to the nearest sample, and tentative status. These counts measure implementation agreement on one fixture. A separate score from a musician would be needed to assess the interpretation.

## Regenerate the local model

Both WebAssembly builds are checked in. Only regeneration requires Python 3.9+ and Zig 0.13.0.

```sh
python3 Checks/BuildBasicPitch.py /path/to/Saaj-iOS --zig /path/to/zig
```

The exporter checks the graph and weight digests before packing float32 tensors, reorders convolution kernels for contiguous access, and compiles a SIMD and scalar build. The page downloads only the compatible variant (about 150 KiB). Each instance uses a fixed 9.25 MiB WebAssembly arena, excluding the original audio, decoder events and all other processing. It imports only exp and log.

Serve both files in vendor/basic-pitch/ along with the licence. The worker loads the bytes through a same-origin fetch. If setting a content security policy, allow same-origin workers, scripts and fetches, and permit WebAssembly compilation through `'wasm-unsafe-eval'` under `script-src`. No general JavaScript eval permission is needed.
