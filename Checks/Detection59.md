# Web phrase and accompaniment checks in 0.59

The browser now estimates which harmonics persist across a four-second passage. It reduces their contribution to melody analysis only when another line moves independently. The player still uses the original audio. For uncertain notes, a second pass matches four surrounding notes in repeated phrases, allowing changes of tempo and key. A clear local landing, disagreement between repeats or insufficient pitch evidence blocks a substitution.

Playable keeps short notes with a clear attack and harmonic support. It joins shallow, continuous pitch oscillations when the same note and supporting tones return. Expressive keeps the finer transcription. Manual edits are protected.

## Paired comparison with 0.58

The same 40 Vocadito singers appear in all three conditions. A1 and A2 are different human annotations. The measure is exact MIDI at each annotated note midpoint. Gaps count as misses. The backing is one looped harmonium sample per singer at the indicated RMS relative to the vocal.

| Playable | Reference | Exact MIDI | Octave misses | Gaps |
|---|---|---:|---:|---:|
| Voice | A1 | 1,677 → 1,718 / 2,237 | 4 → 4 | 230 → 203 |
| Voice | A2 | 1,519 → 1,559 / 1,876 | 1 → 1 | 92 → 72 |
| Half-level vaja | A1 | 1,121 → 1,641 / 2,237 | 56 → 12 | 126 → 230 |
| Half-level vaja | A2 | 1,066 → 1,474 / 1,876 | 51 → 13 | 71 → 99 |
| Equal-level vaja | A1 | 660 → 1,600 / 2,237 | 67 → 20 | 27 → 242 |
| Equal-level vaja | A2 | 632 → 1,447 / 1,876 | 66 → 21 | 12 → 88 |

The biggest gains come from suppressing a sustained backing note. This creates more gaps where the old tracker would keep reporting a pitch. On equal-level A1, 75 gaps occur in the underlying estimate. The remaining 167 occur during practice filtering. The final attack and oscillation review reduced Playable gaps from 263 to 242. Guessing the nearest neighbouring key would introduce more errors.

These are development mixtures with unusually stable accompaniment. They do not establish accuracy on live recordings with changing chord voicings. On the December 18 working arrangement, Playable improved from 59 to 60 of 91 midpoints and from 1,356 to 1,360 of 1,944 samples at 10 ms spacing. Matches within 80 ms before octave arrangement rose from 57 to 58 and unmatched presses from 29 to 30. The underlying estimate remained at 64 of 91 midpoints. This arrangement lacks independent musician verification.

Across 487 recordings, initial Sa remained correct on 298 of the 434 labelled items. Playable notes went from 56,421 to 55,835. Intervals of at least an octave with gaps under half a second went from 1,483 to 1,490 after arrangement, including 15 in the four supplied recordings in both versions. These counts measure motion. Most inputs have no labels for individual notes. Thirteen additional recordings retained ten such intervals.

## Controls

On generated phrases with a deliberately displaced note near a rounding boundary, the intended pitch matched 36/36 times, up from zero. With a grace note in the reference phrase it matched 34/36, also up from zero. Clear variations, conflicting repeats and unrelated phrases each preserved 36/36. Under a louder synthetic held reed the moving melody matched 190/204 midpoints, up from 37. The isolated parts each retained all 204.

Run `node analysis-phrase-test.mjs` and the [recording checks](Detection58.md#reproduce). Compare each revision with its own interpretation.js because the practice filter changed too.
