# Recognising the cycle and keeping the octave in Vismaad 0.53

## Listen through the fill

Try counting Teentaal over a recording. Keep four groups of four going through a fast passage. Wave on 9. In the common theka the stroke on 9 can still be a ringing Dha. The lighter stretch runs from 10 through 13. If you put the wave on the first light stroke you can shift every subsequent sam by a beat. [DigiTabla’s demonstrations](https://digitabla.com/reference/compositional-forms/theka/) include differences between the written divisions and the strokes musicians actually play.

Next, sing the returning line. The pickup can start before the first beat. Listen for where the refrain lands against the tabla, then see if the next return agrees. [DigiTabla’s examples of sam](https://digitabla.com/reference/concepts-and-definitions/tal/sam/) illustrate the role of that landing. A single return can fit several different counts, especially when the bass is masked. A good test is whether a proposed count predicts what comes next. The distinction between meter, tempo and alignment also matters in [Srinivasamurthy and colleagues’ work on automatic meter analysis](https://archives.ismir.net/ismir2017/paper/000093.pdf).

### What the code can check

- On short clips the Swift detector now compares plausible slower and faster counts. It checks several multiples of the pulse, attacks between beats and the changing resonance of the bayan before replacing a six or eight count. A separate search can use a partial repeat of a longer cycle when the normal analysis has no match. A close competing rotation can leave sam undecided. Established longer sections keep their existing context analysis.
- The browser also compares attacks and stroke colour with written thekas, checks for repetition in beat coordinates as tempo changes and follows local beat times while guarding against a jump to an intervening stroke. Uniform clicks can supply tempo alone. Timing tests account for the early response of the spectral attack detector.
- These are acoustic comparisons. The detector cannot recognise the meaning of a sung line or reliably transcribe every individual bol. The number of variations available for playback is a poor measure of recognition coverage. No new model was trained.

## When a swar jumps up or down

An overtone twice the played frequency can dominate the attack of a harmonium reed or vowel. The apparent note then has the right pitch class but sits an octave high. Conversely, two similar periods can be mistaken for one longer cycle. [Salamon and Gómez](https://mtg.upf.edu/system/files/publications/SalamonGomezMelodyTASLP2012.pdf) describe using pitch contours for octave error reduction. [YIN](https://www.ee.columbia.edu/~dpwe/e6820/papers/deChevK02-yin.pdf) describes pitch estimation from periodicity.

- The iPhone vocal path checks short attacks against the surrounding line, harmonic strengths and waveform periods. A competing attack or overlapping source can veto a correction. The simplified line inherits a change only when timing and the detailed reading agree.
- The browser checks whether one harmonic series accounts for most of the peak energy. It looks for odd as well as even harmonics and follows that evidence across consecutive frames. A stable series can identify a real leap even when the earlier estimate merged two notes. The correction stops at another measured series. On low reeds the fundamental sometimes arrives too late, and lowering the threshold indiscriminately introduced mistakes on other instruments.
- Both platforms refresh derived analysis. The web app retains a previously edited main line so index-based corrections still address the same notes. That line keeps its earlier automatic pitch estimates.

## Results against the preceding builds

These are development comparisons. The recordings have been used during development, several excerpts come from the same performance and some test notes repeat. Percentages here do not predict accuracy on an unseen shabad.

### Taal and sam

The [Saraga](https://mtg.github.io/saraga/access.html) excerpts include 182 clips with multiple returns and 139 clips with one. The subset with a comparable name contains 180 and 104 clips respectively. A match uses one predicted sam and one annotated return within 70 ms. Each unmatched prediction counts as an extra. F1 is twice the matches divided by the sum of predicted and reference counts. Name and timing are scored separately. The web name check samples the guide at five seconds.

| Engine and passage | Correct name | Wrong name | Undecided | Sam matches | Extra | Sam F1 |
|---|---:|---:|---:|---:|---:|---:|
| Swift, multiple | 163 → 165 / 180 | 11 → 9 | 6 → 6 | 406 → 408 / 477 | 44 → 42 | 87.6 → 88.0% |
| Swift, single | 37 → 38 / 104 | 20 → 16 | 47 → 50 | 44 → 44 / 139 | 59 → 52 | 36.4 → 37.4% |
| Web, multiple | 149 → 151 / 180 | 13 → 13 | 18 → 16 | 356 → 372 / 477 | 66 → 55 | 79.2 → 82.3% |
| Web, single | 26 → 36 / 104 | 21 → 15 | 57 → 53 | 22 → 34 / 139 | 88 → 53 | 17.7 → 30.1% |

On 67 unmetered excerpts Swift kept zero markers and the browser went from 41 to zero. On a separate 49-recording set with 390 name checkpoints, Swift retained 329 correct with zero wrong and 61 undecided. Web improved from 89 to 135 correct and from 68 to 42 wrong. Swift retained 274 and 263 correct names on warped and ramped versions respectively. The browser had 36 and 31 correct on those harder versions. Slow cycles and substantial tempo changes remain weak points.

In Gaud Malhar the Swift analysis changed from Keharwa to Teentaal and recovered all three returns. In Lalit the name improved to Jhaptal but the one previous timing match was lost. In a Piloo excerpt withdrawing an unsupported count also lost a timing match. The single-return improvement on Swift comes from fewer extra markers. The earlier full-performance and longer excerpt sets were unavailable for this rerun.

### Melody

On 40 isolated [Vocadito](https://zenodo.org/records/5557945) recordings the Swift Playable vocal path was scored at each reference note midpoint. The two annotation sets describe the same audio. An octave error here means a difference of exactly 12 semitones.

| Reference | Exact MIDI | Octave errors | No note |
|---|---:|---:|---:|
| Annotator 1 | 1,835 → 1,838 / 2,237 | 5 → 2 | 38 → 38 |
| Annotator 2 | 1,642 → 1,644 / 1,876 | 3 → 1 | 13 → 13 |

The browser test alternates real sample-bank pitches, including genuine octave leaps. It checks the middle of each note at four durations. These are repeated probes of 130 positions, with no backing instruments.

| Samples per note at 11,025 Hz | Exact MIDI / 130 | Octave errors |
|---|---:|---:|
| 3,072 | 78 → 119 | 51 → 11 |
| 4,096 | 81 → 125 | 48 → 5 |
| 5,500 | 86 → 125 | 43 → 5 |
| 7,350 | 89 → 127 | 39 → 3 |

On the December shabad study the browser improved from 1,304 to 1,333 correct pitches out of 1,944 time samples spaced 10 ms apart. Exact octave misses fell from 29 to zero. There were still 127 samples without a detected note. A sustained pitch contributes many correlated samples.

For the same recording, exact MIDI with an onset within 80 ms was unchanged. Swift Main tune matched 46/49 opening notes with four extras and 40/42 vocal-entry notes with two extras. Web Playable matched 30/49 with 21 extras and 26/42 with 13 extras. Improving register alone leaves missed attacks, extra notes and competing voices unresolved. The working shabad reference has no independent musician verification.

See the [web checks](../README.md) for the self-contained instrument and pulse tests. To score local audio use `node Checks/RhythmBenchmark.mjs references.json /path/to/pcm`. Provide mono 11,025 Hz Float32 little-endian files and a JSON array with one object per clip. For example, `[{"file":"take","taal":"Teentaal","seconds":[5],"sam":[1.2,9.2]}]` checks take.pcm at five seconds and tests two expected returns. An empty sam array counts all generated returns as extras. Omit the field for name-only scoring.
