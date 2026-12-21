# Intonation and playable register in the browser

## Two causes of wrong notes

A spread of peaks across a semitone can leave very little agreement about tuning. Previously the angle of that small residual could still move all subsequent note boundaries by up to 32 cents. The tracker now weights the angle by the concentration of the votes. A separate recent estimate can take over when the peaks agree locally and the tuning has moved.

The browser keeps the fractional pitch of each candidate until it knows the melodic path. A note approaching the halfway point can join the next swar up to three hops earlier if the pitch settles there. Over a persistent accompaniment, this needs at least two frames of strong, independently supported harmonic evidence. Repeated boundary crossings are treated as one held note only within a narrow contour, without a new attack and with a clear majority on one side. This uses no preferred scale or list of allowed notes.

A second error happened after transcription. Compact could overwrite a correctly measured leap to minimise travel on the keyboard. Playable now keeps a note in register when a dominant fundamental or coherent harmonic series supports it for at least half of a note lasting 130 ms or more. Settled notes lasting at least 180 ms with confidence of at least 0.45 also bound corrections. Short or uncertain notes can still move by octaves. Manual edits remain fixed.

## December 18 working study

At 29.25–29.39 s the pitch coming down from D4 spends several frames near the halfway point before landing on C♯4. The new boundary matches 12 of 14 annotated samples, up from five. The D♯4 at 27.33–27.69 s still matches just nine of 36. This is a working arrangement without independent musician verification.

| Measure | 0.57 | 0.58 |
|---|---:|---:|
| Raw exact MIDI, 10 ms samples | 1,395 / 1,944 | 1,402 / 1,944 |
| Raw note midpoints | 63 / 91 | 64 / 91 |
| Raw semitone misses | 277 | 270 |
| Raw octave misses / gaps | 0 / 100 | 0 / 100 |
| Playable exact MIDI, 10 ms samples | 1,312 / 1,944 | 1,356 / 1,944 |
| Playable note midpoints | 56 / 91 | 59 / 91 |
| Playable octave misses / gaps | 32 / 280 | 0 / 275 |
| Expressive onset matches within 80 ms | 64 with 52 extras | 65 with 51 extras |
| Playable onset matches before octave arrangement | 56 with 29 extras | 57 with 29 extras |

## Vocal and mixture checks

The two annotators describe the same 40 Vocadito recordings. Exact MIDI is scored at each annotated midpoint including gaps. Octave misses are exactly 12 semitones away. Playable includes both the detail filter and Compact. The backing is one recorded vaja note chosen by file number and looped at the stated RMS ratio. These development mixtures do not measure performance on a live harmonium doubling the singer.

| Reference | Raw exact MIDI | Playable exact MIDI | Playable octave misses | Playable gaps |
|---|---:|---:|---:|---:|
| A1 clean | 1,564 → 1,766 / 2,237 | 1,378 → 1,677 | 99 → 4 | 238 → 230 |
| A2 clean | 1,387 → 1,564 / 1,876 | 1,260 → 1,519 | 91 → 1 | 95 → 92 |
| A1, 0.5 | 1,178 → 1,182 / 2,237 | 953 → 1,121 | 219 → 56 | 130 → 126 |
| A2, 0.5 | 1,103 → 1,107 / 1,876 | 906 → 1,066 | 203 → 51 | 74 → 71 |
| A1, 1.0 | 684 → 685 / 2,237 | 585 → 660 | 132 → 67 | 27 → 27 |
| A2, 1.0 | 645 → 647 / 1,876 | 559 → 632 | 125 → 66 | 12 → 12 |

On the clean voices, raw A1 gained 326 matches and lost 124. A2 gained 265 and lost 88. Raw gaps changed from 74 to 76 for A1 and from 23 to 20 for A2. Compact moved 14 notes across the 40 clean tracks, down from 282. Equal-level backing still obscures most vocal notes. The biggest improvement on those mixes comes from preserving existing notes during practice.

## Controls and regressions

* Recorded instrument banks deliberately alternating octaves kept raw scores of 119, 125, 125 and 127 out of 130 at four note lengths. Compact rose from 99 at every length to the same scores as raw.
* A generated wavering tone was rendered as one intended key in 28 of 30 trials, up from 10. Turns, chromatic steps and glides remained exact in all 30 trials each. Switching tuning from 31 cents sharp to 31 cents flat or vice versa gave 605, 620 and 629 correct midpoints out of 640 at three speeds, up from 320, 320 and 322.
* The low vocal sweep held at 3,136 / 3,136. The generated line against a recorded vaja stayed at 216, 212, 214 and 196 / 216 at four levels.
* On the 487 overlapping inputs, exact initial Sa fell from 299 to 298 of 434 labelled inputs. Neither pass detected an additional change of Sa. Playable intervals of at least 12 semitones with gaps below half a second went from 1,679 to 1,672 before octave arrangement and from 29 to 1,483 afterwards. The four supplied recordings went from 16 to 16 before and zero to 15 after. The 13 additional comparisons went from 22 to 23 before and zero to 10 after. These intervals include both real leaps and errors. The recordings lack labels for individual jumps.

## Reproduce

Run the Node checks from Web. The optional voice directory contains the original Notes annotations and mono 11,025 Hz Float32 exports under Audio, as described in analysis-voice-test.mjs. Set REGISTER_BASELINE to the previous DSP module's absolute path for paired intonation, register, overlap and voice measurements. The onset and scale checks use the current module.

```sh
node analysis-intonation-test.mjs
node analysis-register-test.mjs "$DECEMBER_PCM" "../../Harmonium Study/Notes.csv"
node analysis-test.mjs "$DECEMBER_PCM" "../../Harmonium Study/Notes.csv"
node analysis-voice-test.mjs "$VOCADITO" "$INPUTS"/*.pcm
node analysis-overlap-test.mjs "$VOCADITO"
node analysis-scale-test.mjs
```
