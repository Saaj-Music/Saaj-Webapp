# Tracking a melody through overlapping pitches in the browser

## What the tracker missed

On the December 18 working harmonium study the previous tracker missed 611 of 1,944 annotated 10 ms samples. Of these, 295 were one semitone away and 127 had no note. The reference key was absent from the six candidates at the nearest analysis time on 379 misses. These counts overlap. There were no misses of exactly one octave on the annotated passages.

A separate controlled test exposed an octave problem elsewhere. At a backing level of 0.4 times the lead RMS, a held F3 on the vaja overlapped a generated G3. The decoder found G3 but the register review changed it to C2. Peaks from the two instruments happened to fit a single low harmonic series.

## Changes

* Reserve two additional pitch candidates for short overlaps. These need measured energy now and a top-three ranking at two other times within 70 ms. A wider unrestricted search lost short turns in the study.
* Follow a persistent backing note over a sliding 3.5 seconds. Require another pitch with its own fundamental and both even and odd harmonics. Reduce the melodic weight of the persistent pitch and likely related partials. Keep the original spectrum for chord support.
* When a backing tone appears in over 90% of the window, use the lower note's independent odd harmonics to reduce the weight of its upper octave. Review a disputed low series as a group before replacing a rooted melody.

## Working study

| Measure | Previous | Revised |
|---|---:|---:|
| Exact pitch at annotated times | 1,333 / 1,944 | 1,395 / 1,944 |
| Exact pitch at note midpoints | 59 / 91 | 63 / 91 |
| Gaps at annotated times | 127 | 100 |
| Semitone misses | 295 | 277 |
| Exact octave misses | 0 | 0 |
| Expressive onset matches within 80 ms | 64 with 58 extras | 64 with 52 extras |
| Full range onset matches within 80 ms | 56 with 34 extras | 56 with 29 extras |

The C♯4 turn at 27.27–27.33 now matches all six samples. G♯3 at 31.52–31.69 improved from zero to nine of 17, while the following C♯4 dropped from nine to four of 12. The F♯3 at 2.07–2.145 lost five correct samples. The D♯4 at 27.33–27.69 still matches only nine of 36. Timing and short-note recovery remain open problems. This study is a working arrangement, without independent musician verification.

## Controlled overlap checks

Each of the same 40 Vocadito recordings was mixed with one looped vaja sample, chosen by file number. The gain uses the RMS of the clean voice and of one backing loop. A1 and A2 independently annotated the clean vocal notes. We score exact MIDI at their note midpoints, with gaps counted as misses. Both sets describe the same audio.

| Annotation and backing RMS ratio | Exact MIDI | Octave misses | Gaps |
|---|---:|---:|---:|
| A1, clean | 1,563 → 1,564 / 2,237 | 16 → 15 | 82 → 74 |
| A2, clean | 1,383 → 1,387 / 1,876 | 7 → 6 | 24 → 23 |
| A1, 0.5 | 901 → 1,178 / 2,237 | 90 → 55 | 6 → 18 |
| A2, 0.5 | 860 → 1,103 / 1,876 | 92 → 49 | 0 → 7 |
| A1, 1.0 | 372 → 684 / 2,237 | 65 → 59 | 1 → 1 |
| A2, 1.0 | 353 → 645 / 1,876 | 64 → 59 | 1 → 0 |

The equal-level mixes still lose most vocal notes. These are development checks with artificial, stationary backing. A live harmonium following the singer can change notes at the same time and requires separate validation.

A generated moving harmonic line over recorded vaja notes scored 216 → 216, 135 → 212, 162 → 214 and 74 → 196 exact midpoints out of 216 at backing ratios 0, 0.4, 0.8 and 1.2 respectively. The generated fast low vocal sweep stayed at 3,136 / 3,136. Genuine octave alternation in the instrument bank stayed at 119, 125, 125 and 127 out of 130 at four note lengths.

## Continuity checks

These count Full range jumps of at least 12 semitones between notes separated by less than half a second. The clips overlap and lack verified jump labels. A reduction can also include real leaps. The compact arrangement in Playable runs after transcription and has no effect on the pitch scores above.

| Inputs | Previous | Revised | Revised compact |
|---|---:|---:|---:|
| Four supplied recordings | 16 | 16 | 0 |
| 49 taal files | 196 | 184 | 1 |
| 67 unmetered excerpts | 175 | 75 | 0 |
| 139 single-return excerpts | 247 | 174 | 0 |
| 182 multiple-return excerpts | 195 | 167 | 0 |
| 37 extended excerpts | 431 | 236 | 4 |
| Nine full performances | 1,613 | 827 | 24 |
| Total on 487 inputs | 2,873 | 1,679 | 29 |
| 13 additional comparisons | 20 | 22 | 0 |

Initial Sa matched 297 → 299 of 434 labelled inputs. Neither run detected a change of Sa on these 487 inputs.

## Reproduction

Run the Node checks from Web. The optional Vocadito directory holds Audio/vocadito_1.wav.pcm through number 40 in 11,025 Hz mono Float32 and the original Annotations/Notes CSV files. Set REGISTER_BASELINE to an absolute path to the previous DSP module to compare overlap, register and voice checks. The checks also work without external inputs when the optional arguments are omitted.

```sh
node analysis-overlap-test.mjs "$VOCADITO"
node analysis-register-test.mjs "$DECEMBER_PCM" "../../Harmonium Study/Notes.csv"
node analysis-test.mjs "$DECEMBER_PCM" "../../Harmonium Study/Notes.csv"
node analysis-voice-test.mjs "$VOCADITO" "$INPUTS"/*.pcm
node analysis-scale-test.mjs
```
