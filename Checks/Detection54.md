# Browser rhythm analysis in 0.54

## How a phrase can help

When a short clip ends before the theka repeats, the player first checks for an established count. If the count is unclear, the browser tests a partial Jhaptal, Ektaal or Teentaal against the changing bass sound, the pulse and the strength of the stroke at each possible landing. It needs at least four fifths of the cycle in view.

An independent pitch check looks for a change of pitch classes into a sustained sound. A steady drone has little change. A passing ornament has little sustain. An arrival can help choose between possible downbeats when the drum evidence is already strong. A held note on its own cannot decide sam. This extra check applies to clips of up to 15 seconds.

For uninterrupted recordings of 16–90 seconds the browser also follows successive attacks while the spacing gradually changes. It can bridge one missing stroke. If the original analysis is undecided, a slower count can qualify through repetition, clear bass or subdivision structure, and consistent local beat spacing. Competing slow counts that point to different taals are left unresolved. Longer performances keep their existing windowed analysis. The app refreshes stored analyses on next use and preserves previously edited main lines.

## Development results

The [0.53 methods and caveats](Detection53.md) still apply. Sam uses one-to-one matches within 70 ms. Extras are unmatched predictions. F1 accounts for missed returns and extras. The transformed sets reuse the 49 recordings and the two context lengths reuse the same musical events.

| Set | Matched sam | Extra | F1 |
|---|---:|---:|---:|
| 182 excerpts with multiple returns | 372 → 374 / 477 | 55 → 55 | 82.3 → 82.6% |
| 139 excerpts with one return | 34 → 40 / 139 | 53 → 54 | 30.1 → 34.3% |
| 37 extended excerpts | 140 → 140 / 183 | 25 → 25 | 80.5 → 80.5% |
| 9 complete performances | 694 → 694 / 882 | 139 → 139 | 80.9 → 80.9% |

On the 37 extended excerpts, scoring only the designated return in a ten-second cut improved from 5 to 8 matches. Letting the browser analyse the surrounding audio gave 27 matches in both versions. All 67 unmetered excerpts remained clear of sam markers.

| Name checkpoints | Correct | Wrong | Undecided |
|---|---:|---:|---:|
| Multiple returns | 151 → 152 | 13 → 13 | 16 → 15 |
| One return | 36 → 42 | 15 → 15 | 53 → 47 |
| 49 recordings | 135 → 151 | 42 → 42 | 213 → 197 |
| Warped versions | 36 → 55 | 34 → 34 | 320 → 301 |
| Tempo ramps | 31 → 51 | 30 → 30 | 329 → 309 |

Single-return clips still miss most annotations. The tempo changes still leave many excerpts undecided. These development results do not establish performance on unseen kirtan.

Run `node analysis-clock-test.mjs` for the incomplete nine-matra Jhaptal tests, attack timing and unaccented pulse controls. The [local benchmark runner](RhythmBenchmark.mjs) accepts the same recording manifests as in 0.53.
