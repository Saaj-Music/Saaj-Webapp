# Following a melodic voice in the browser

Two different problems can sound like a random leap. A tracker can follow the singer’s second harmonic, or a real bass note may be awkward to play in the middle of a short phrase. The first calls for better transcription. The second is a choice of arrangement.

## What changed

Previously the tracker could recognise a clean harmonic series and still ignore it when a syllable lasted less than six analysis frames. In a fast, low vocal line the strongest spectral peak could then win for several consecutive syllables. The revised pitch path uses the series before choosing a line. It looks for movement within two semitones over nine frames and within five semitones over a wider window of about one second. A candidate must also have a fundamental and both odd and even harmonics in the current frame. The extra vote leaves the original confidence measurement independent of the phrase.

In the supplied December 14 recording at 23:38, the F3 → F2 → F3 around 1.7 seconds has clear low-frequency support. Both versions of the browser hear it. That is evidence about what sounds in the recording. It cannot establish which hand or musical part the player intended.

The optional compact arrangement works after the musical detail filter. It compares octave choices across an entire connected line and preserves steps. It resets at a half-second break or change of Sa. Timing, pitch classes, supporting chord notes and manual corrections stay intact. Compact output is never used to judge transcription accuracy.

## Development checks

The two annotators marked the same 40 Vocadito recordings independently. Exact MIDI at the annotated midpoint includes missing predictions in the denominator. An octave miss means a difference of exactly twelve semitones.

| Vocal reference | Exact pitch | Octave misses | Missing |
|---|---:|---:|---:|
| A1 | 1,546 → 1,563 / 2,237 | 29 → 16 | 83 → 82 |
| A2 | 1,369 → 1,383 / 1,876 | 19 → 7 | 25 → 24 |

A1 gained 20 matching midpoints and lost three. A2 gained 17 and lost three. The Playable line had 37 → 27 large jumps across these recordings. The December 18 working harmonium study stayed at 1,333 / 1,944 correct 10 ms frames with 127 missing and zero exact octave misses. Tests that deliberately alternate octaves in the recorded instrument bank stayed at 119, 125, 125 and 127 matches out of 130 for four note lengths. In 448 generated short vocal runs the tracker improved from 2,707 to 3,136 correct midpoints out of 3,136. The generated runs share a harmonic recipe and are a regression check.

The table counts intervals of at least 12 semitones between adjacent Playable notes separated by less than half a second. Each source was processed as 11,025 Hz mono audio. The 487 inputs include overlapping excerpts. The 13 additional comparisons use local PCM extracts of the music files and overlap the taal set. The original 487 inputs had no detected Sa changes and exact Sa stayed at 297 / 434 labelled inputs. These are development checks on available material. No independent musician has classified the individual leaps.

| Inputs | 0.55 | 0.56 | Compact arrangement |
|---|---:|---:|---:|
| Four supplied recordings | 16 | 16 | 0 |
| 49 taal files | 198 | 196 | 0 |
| 67 unmetered excerpts | 180 | 175 | 0 |
| 139 single-return excerpts | 245 | 247 | 0 |
| 182 multiple-return excerpts | 196 | 195 | 1 |
| 37 extended excerpts | 426 | 431 | 6 |
| Nine full performances | 1,616 | 1,613 | 32 |
| Total on 487 inputs | 2,877 | 2,873 | 39 |
| 13 additional comparisons | 20 | 20 | 0 |

## Reproduce

Run `node analysis-voice-test.mjs` for the generated vocal sweep, manual edits, phrase resets and compact playback. Optionally pass a Vocadito directory with its Notes annotations and 11,025 Hz Float32 PCM exports as indicated in the script. Additional arguments select mono Float32 PCM recordings for the continuity counts. Use a dash in place of the directory to skip Vocadito. Set `REGISTER_BASELINE` to the previous analysis-dsp module path to compare. Run `node analysis-register-test.mjs` for the recorded banks, `node analysis-test.mjs` for the deliberate leap and harmonic controls and `node analysis-scale-test.mjs` for changes of Sa.
