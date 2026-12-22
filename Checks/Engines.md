# Comparing Saaj’s transcription engines

## What runs

| Stage | Browser on its own | iPhone and optional Mac host |
| --- | --- | --- |
| Main melody | Spectral tracking, periodicity, Basic Pitch, register checks and variable-length phrase alternatives | Swift voice and instrument analysis, repeated phrases, neighbouring lesson pages and optional RMVPE and FTANet-Carnatic evidence |
| Played keys | Basic Pitch in WebAssembly | The same Basic Pitch weights in Core ML |
| Separation | Four estimated groups | Five parts, with the hybrid refinement when available |
| Rhythm | Browser beat and cycle analysis | Native beat grid, section estimates and tabla strokes |

The iPhone runs the Swift pipeline directly. The host compiles the same source for macOS. Hardware, decoder, resampling and available memory can affect results. The static package never connects to the host. It uses the worker and can fall back to a spectral estimate when WebAssembly is unavailable. The built-in study uses a prepared score, so import the raw recording to test either engine.

When choosing a separated source, the host receives the original mix again to recover tempo, Sa and repeated phrases. **Main tune · voice + keys** appears after enhanced separation. It uses both stems with the original and leaves the audible mix alone. In the browser this review is explicit so an arrangement or manual edit stays in place when Parts finishes. **Piano & chords · mix** and the separated keyboard’s chord view have separate caches. The basic player can select the lead or sustained backing from its four groups.

The browser stores the original recording and main score in IndexedDB. Reopening an edited main score preserves the note identifiers that anchor corrections. A new session needs fresh separation and alternate source estimates. Remote use requires a per-recording decision. The Mac preview is a loopback service with no user accounts or public listener. See the [setup and privacy notes](../README.md).

## How to compare

Use Node 22.18+, Playwright and a 44.1 kHz PCM16 test clip with a melody. Start the two previews on the ports in the [README](../README.md). The native tests require Xcode and the iPhone model bundles. Build the command-line binary from that same checkout.

```sh
bash "$IOS/Checks/build-native-analysis.sh" /tmp/saaj-engine
/tmp/saaj-engine analyze "$CLIP" "$IOS/Models" > /tmp/saaj-direct.json
node Checks/BasicPitch.mjs --ios="$IOS" chromium webkit firefox
for browser in chromium webkit firefox
do
  node Checks/EngineParity.mjs "$browser" http://127.0.0.1:4283 "$CLIP" /tmp/saaj-direct.json
  node Checks/EngineParity.mjs "$browser" http://127.0.0.1:4173 "$CLIP"
done
node Checks/EngineConsent.mjs "$CLIP"
node Checks/ModelReview.mjs "$VOCADITO" /tmp/saaj-engine "$IOS/Models"
```

The live import check uses a short vocal clip. Chrome, WebKit and Firefox preserved every field in the host response exactly, with 19 Playable notes and one page reviewed by each new model. We also tested five-part mixing, the vocal source, combined voice and keys, keyboard chords and a cached reload. Against a separate native decode, integer pitches and counts must agree. Allow one sample for attack and beat times, one analysis hop (55/11,025 seconds) for note releases, 1/44,100 BPM for tempo and 0.0001 for confidence differences. The standalone browser used its local model and made no analysis requests. [Basic Pitch parity](BasicPitch.md) covers the 40-second Yaman study.

The native adapter check for the 83-second recording preserved 227 Playable notes, 74 supporting events, 89 beats and 25 tabla strokes. A separate 16-second check preserved 39 vocal notes and 53 harmonium notes with 22 supporting events. These checks establish software agreement. They cannot tell us which notes a musician would choose. Similarly a successful sum of the five parts checks reconstruction and timing while allowing leakage between instruments.

## Variable-length phrase test

The standalone browser now keeps the original Playable path as an option. It carries fractional pitch from the harmonic tracker into the next pass and checks it against a second measurement of waveform periodicity every 10 ms. Basic Pitch provides independent key attacks. Both contours are temporary worker data. Long gaps, a change of Sa and unvoiced breaths after a sustained ending separate the melody into phrases. The breath threshold follows the local beat length.

[GesturePath](../gesture-path.js) searches possible sequences of presses in each phrase. A few examples are splitting a held key into two landings, recovering two linked approaches, preserving a returning pitch, restoring an omitted key and consolidating a brief excursion under a held key. A proposal cannot consume another proposal's source event. Added notes have their own time-based edit IDs. A user's edited main score is retained, and unedited standalone scores are refreshed. When a Mac host supplies a native Playable score, the browser reads it directly without running a second correction pass.

### Results on existing recordings

| Input | Reference | Exact midpoint matches | Matched attacks | Extra attacks |
|---|---|---:|---:|---:|
| 188 available singing and mixed inputs | A1 | 6,284 → 6,314 / 8,608 | 5,517 → 5,529 | 6,231 → 5,870 |
| Same inputs | A2 | 5,661 → 5,692 / 7,165 | 4,564 → 4,574 | 7,184 → 6,825 |
| 202 historical inputs including cache | A1 | 6,478 → 6,508 / 9,102 | 5,683 → 5,695 | 6,599 → 6,238 |
| Same historical inputs | A2 | 5,824 → 5,855 / 7,549 | 4,691 → 4,701 | 7,591 → 7,232 |
| Shabad, 11.025 kHz test copy | Study | 63 → 71 / 91 | 58 → 62 | 30 → 28 |
| Shabad, 44.1 kHz source | Study | 63 → 69 / 91 | 58 → 62 | 30 → 28 |

The historical set has **14 unavailable source files**. Replaying cached spectral and Basic Pitch observations reproduced those guides, with no new contour evidence. The same 14 historical scores appear on both sides. Separate replacement mixes were tested outside the main totals. A1 improved from 249 to 251 matches out of 494. A2 improved from 233 to 235 out of 384.

The shabad reference is a provisional harmonium arrangement. Both inputs gained four main notes, from 36 to 40 out of 47. Short turns went from 27 to 31 out of 44 on the reduced copy and from 27 to 29 on the full-rate copy. Only the two annotated passages count for shabad extra attacks in this table. The [full comparison](GestureResults.tsv) also counts 35 guide attacks in the unannotated instrumental interlude on each side. An attack can match only one reference note of the same MIDI pitch within 80 ms.

The two annotation sets describe the same 40 source recordings and their derived mixtures. On A1, 63 midpoint misses were recovered and 33 previously matching notes were lost. On A2 those counts were 47 and 16. On A1, midpoint matches on notes under 100 ms fell from 912 to 908 out of 2,055. Notes of 100 ms or longer improved from 5,566 to 5,600 out of 7,047. The even-numbered source subset lost four and nine matched attacks despite improving on midpoint agreement. Both subsets informed development. The 24 keyboard tests stayed at 206/390 midpoint matches.

The sweep included 767 original audio inputs, 14 historical cache replays, a full-rate copy of the shabad and 14 replacement mixes. All 796 pairs passed timing and edit-anchor integrity checks. Of these, 259 had a labelled reference. Chrome, Firefox and WebKit each matched 69 of 91 on the full-rate WAV during separate browser import checks. These development results cannot establish performance on unseen singers.

### Run the comparison

Use a private manifest, matching pre-update score directory, a separate manifest of readable audio inputs and a fresh output directory. The optional cache replay uses an older score directory for tonic sections. The paired scorer is in the iOS checkout and is independent of both engines. Supply the study CSV only to the scorer.

```sh
node gesture-path-test.mjs
node phrase-review-test.mjs
node lesson-test.mjs
node Checks/BenchmarkBrowser.mjs "$AVAILABLE" "$AFTER"
node Checks/ReplayGesture.mjs "$MANIFEST" "$FEATURE_CACHE" "$PRE_PHRASE" "$BEFORE" "$AFTER"
python3 "$IOS/Checks/GestureComparison.py" "$FIXTURES" "$MANIFEST" "$AFTER" "$REPORT" --before "$BEFORE" --study "$STUDY"
```

## Earlier Playable phrase comparison

The [standalone phrase review](../phrase-review.js) compares several ways to play a sung line. A short excursion to the next key might be a new attack or part of a sustained vowel. The worker retains the fraction of frames that settle near the key centre, the direction of intonation and evidence of a fresh attack. It compares those with independent Basic Pitch events and with nearby notes in repeated passages. The alignment allows tempo and key changes and a short inserted ornament. A settled variation or conflicting returns prevent replacing a note. The best path through competing note and sustain choices keeps original time and source indices. A final pass checks omitted turns against recorded evidence.

This applies to Playable on Main tune and Vocals when Basic Pitch events are available. A manual correction takes priority. Original notes, other levels, the detected Sa, rhythm and audio stay independent. Unedited standalone scores use a new cache version. Reopening an edited score keeps the old note indices.

[Aggregate scores](PhraseResults.tsv) compare the previous Basic Pitch player with this version. Each annotation covers the same 202 singing cases derived from 40 performances. The two sets of labels are scored separately.

| Measure | A1 before → after | A2 before → after |
| --- | ---: | ---: |
| Exact note midpoints | 6,359 → 6,478 of 9,102 | 5,709 → 5,824 of 7,549 |
| Missing midpoints | 883 → 674 | 360 → 241 |
| Octave misses | 172 → 172 | 174 → 174 |
| One-semitone misses | 1,186 → 1,229 | 1,031 → 1,014 |
| Correct attacks within 80 ms | 5,644 → 5,683 | 4,683 → 4,691 |
| Unmatched attacks | 6,883 → 6,599 | 7,844 → 7,591 |

88 cases improved on A1 and 9 declined. On A2, 82 improved and 7 declined. The even source IDs gained 57 and 54 midpoint matches, with 15 more matched attacks on A1 and two fewer on A2. We used the odd IDs for exploration and revisited both sets during regression checks. These figures describe the existing collection. They do not measure generalisation to new performances.

The complete sweep verified timing and pitch bounds for 767 worker outputs and 14 cached replays. Of the 202 singing cases, 188 had source audio available. Those gained 116 and 111 exact matches. The other 14 controlled cases used frozen spectral notes and Basic Pitch events with no additional sub-semitone evidence. The cache replay reproduced the prior pitches and times exactly, then gained 3 and 4 matches with the update. The December 18 shabad, scored separately against provisional notes, went from 60 to 63 of 91. Its gaps fell from 17 to 11, with three more adjacent-key errors. Other practice audio still needs musician annotations.

In an additional comparison across 233 freshly decoded cases, disabling only the new alignment across renditions changed three scores and left exact midpoint counts unchanged. The observed gains came from local phrase choices, including how long to hold a note and when to recover a turn. Synthetic tests separately check repeated lines across transpositions, tempo changes, inserted graces and deliberate variations.

Run the following from the web checkout with Node 22.18 or later. A private fixture manifest contains id, path, rate, duration, group and source. References map each ID to named arrays of [start, end, MIDI]. Use a fresh directory for new worker output. The last argument is optional and must contain matching previous spectral and Basic Pitch data for any missing input. The before directory contains the previous worker’s scores.

```sh
node phrase-review-test.mjs
node lesson-test.mjs
node Checks/BenchmarkBrowser.mjs "$AVAILABLE" "$AFTER"
node Checks/PhraseComparison.mjs "$MANIFEST" "$BEFORE" "$AFTER" "$LABELS" "$EXTRA_LABELS" "$FEATURE_CACHE"
```

## Earlier vocal pitch comparison

Across 202 singing tests derived from 40 recordings, the standalone player improved from 6,318 to 6,359 exact note midpoints out of 9,102 on reference A1 and from 5,666 to 5,709 out of 7,549 on A2. These gains came from eight controlled mixes. The browser follows the lower line only when a sequence of delayed octave pairs and nearby notes support it. The tests include counterexamples for real leaps, simultaneous octaves and selected stems.

The Mac host uses the same Swift review as the phone. In fresh end-to-end runs it improved from 7,505 to 7,511 on A1 and 6,615 to 6,620 on A2. These runs include unreviewed instrumental leads. The iOS checkout includes the full comparison in `Checks/PitchReview.md` and `Checks/PitchResults.tsv`. The batch test uses the fixture sample rate. Browser imports can differ after Web Audio decoding.

Use `node Checks/BenchmarkBrowser.mjs --check` to test the octave rules and `python3 Checks/StudioHostTest.py` to check recovery. The host retries an aborted scoring process once. Timeouts, malformed input, disconnected clients and separation requests are excluded from that retry.

## Earlier 120-clip comparison

The browser now checks extra instrument pitches without letting chord changes split a sustained sung vowel. A short, uncertain octave excursion must be contradicted by a stronger keyboard note and the surrounding register before it moves. A disagreement of one semitone alone leaves the voice unchanged.

Use the 40 original Vocadito recordings with the two note annotations and the mono 11,025 Hz Float32 exports described in [the earlier checks](Detection58.md#reproduce). Each recording is tested alone and with a looped harmonium sample at half and equal RMS. This is a controlled interference test. A live harmonium typically follows and answers the singer, so these results cannot predict accuracy on a live shabad.

The metric counts exact MIDI matches at annotated note midpoints. A gap is a miss. A1 and A2 are separate human transcriptions of the same recordings. The paired native test converts the same input to 44.1 kHz PCM16 for the Mac host. Its bandwidth remains that of the source and the converter reduces the level if needed to prevent clipping. The full-bandwidth test runs separately on the original WAVs.

| Backing | Reference | Browser exact | Mac exact | Missing, browser → Mac | Octave errors, browser → Mac |
| --- | --- | ---: | ---: | ---: | ---: |
| None | A1 | 1,718 / 2,237 | 1,831 / 2,237 | 203 → 34 | 4 → 1 |
| None | A2 | 1,559 / 1,876 | 1,640 / 1,876 | 72 → 16 | 1 → 0 |
| Half | A1 | 1,641 / 2,237 | 1,849 / 2,237 | 230 → 40 | 12 → 1 |
| Half | A2 | 1,474 / 1,876 | 1,649 / 1,876 | 99 → 17 | 13 → 0 |
| Equal | A1 | 1,601 / 2,237 | 1,833 / 2,237 | 242 → 46 | 19 → 1 |
| Equal | A2 | 1,448 / 1,876 | 1,649 / 1,876 | 88 → 17 | 20 → 0 |

All 120 native runs completed the detailed review. The native pipeline named a cycle on 9, 8 and 6 of the 40 recordings at each successive backing level. Neither version of the interference test adds tabla. Exact pitch at a reference midpoint does not measure extra attacks, note boundaries, chords or phrase quality.

The change to browser Playable kept clean and half-level counts unchanged. At equal RMS it recovered one note against each annotation and removed one octave error in each comparison. A previous version allowed a changing supporting chord to disrupt the vocal line and lost correct notes. The test now checks both sets of annotations for losses, missing notes and octave errors at each level.

On the original full-bandwidth recordings, the native engine matched 1,833 of 2,237 midpoints for A1 and 1,643 of 1,876 for A2. It suggested named taals on 9 of 40 unaccompanied performances. A singer can carry a pulse without a tabla. Track named suggestions separately from pulse detection and test them against positive examples with annotated sam before changing thresholds.

## Limits

Each host accepts one active inference and one waiting request. The input limit is one hour per stream, with at most one hour of computation. The player’s decoded audio and mixer buffers can exhaust memory much sooner. The browser’s five stereo buffers have a 200 or 420 MiB budget and individual returned WAVs are capped at 256 MiB. A 28-minute recording exceeds the native web mixer budget. The player will try the lighter browser mix, which can also hit memory limits. The phone app has a separate disk-based mixing path.
