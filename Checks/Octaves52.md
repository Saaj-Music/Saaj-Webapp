# Register review in Vismaad 0.52

When a singer sings C♯3, a strong partial at twice that frequency can sound like C♯4 to a pitch tracker. Both map to the same swar. The choice matters on a harmonium.

## iPhone

The native melody review looks for a jump of at least nine semitones followed by a return. It considers one to five notes and shifts by exactly one octave. A single questionable note must last at most 380 ms, or a longer group must fit within 720 ms. Rests, sustained changes, and clear competing notes guard against rewriting real leaps. Every changed note needs evidence. The algorithm preserves note boundaries and does not transpose the recording.

For the voice, the review compares harmonic energy at three points in the note, the short, medium and long pitch estimates, and the recording’s other pitch evidence. Moving a note *up* needs corroboration. For the keyboard, the independent sounding keys must support the proposed register and its attack. Holding a chord underneath the melody is insufficient. The review runs before edits. A new lesson cache namespace causes computed lessons to regenerate. Library and separation storage retain their existing identifiers.

## Web

The browser has its own spectral and temporal tracker. It saves evidence for the lower fundamental and odd partials before discarding weaker candidates. Odd partials of the lower register cannot be produced by the upper register alone. A connected group must have nearby support for the lower register and become more continuous across its edges. There is no hard cap on the melody’s range.

The exported player score also includes optional supporting pitches. Playable filters isolated or passing notes more aggressively than Expressive. Essential favours longer, more stable notes. The pencil offers per-note correction and a keyboard to replace a phrase with its timing intact.

## Results on development audio

These two passages come from the same 18 December recording. The existing study is a working reference. It is neither independently musician-verified nor a blind test. A match requires identical MIDI pitch and an onset within 80 ms, pairing a reference at most once. Extra presses count against F1. The supplied Yaman example is hand-scored separately and is excluded.

| Engine | Opening matches / 49 | Extras | F1 | Vocal entry matches / 42 | Extras | F1 |
|---|---:|---:|---:|---:|---:|---:|
| Native Main tune before | 46 | 4 | .929 | 40 | 2 | .952 |
| Native Main tune 0.52 | 46 | 4 | .929 | 40 | 2 | .952 |
| Browser Expressive before phrase review | 29 | 42 | .483 | 31 | 20 | .667 |
| Browser Expressive with phrase review | 33 | 38 | .550 | 31 | 20 | .667 |
| Browser Playable with phrase review | 30 | 21 | .600 | 26 | 13 | .642 |

Native measurements use the selected passage through PassageBenchmark.swift. Web measurements use 36 seconds of decoded sound at 11,025 Hz. The two engines have different context. The browser corrected four upper-octave substitutions around 3.40, 3.56, 5.68 and 9.93 seconds. The web algorithm still emits extra transitions. The native difference on these passages was zero.

An additional browser check used 14 local rhythm excerpts. A count of isolated jumps over eight semitones on both sides with neighbours fewer than five semitones apart fell from 14 to 12. Eleven notes changed register. Some real leaps fit this shape, and these excerpts have no note annotations. This check cannot establish musical correctness.

## Tests

- TuneOctaveChecks.swift and InstrumentLessonChecks.swift cover actual changes of register, overlapping pitches, uncertain three-note runs in both directions, breaks, and the preservation of timing. The native test pass also included sung melody, instrumental answers, repeated phrases and swar interpretation.
- analysis-test.mjs covers weak fundamentals, harmonic changes, intentional register changes, chord preservation, silence, source reconstruction, pulse and tempo. The paired synthetic sequences at five pitch centres fix 15 false note assignments while preserving 15 genuine high notes.
- beat-guide-test.mjs covers a manual sam offset, uncertain sections, adaptive tempo and returning to the original grid.

A next independent check needs new recordings and timestamped musician judgements distinguishing a deliberate high answer from a false octave. Include sustained changes of singer and octave doubling. Label rests, attacks and acceptable alternative renditions before running the comparison.
