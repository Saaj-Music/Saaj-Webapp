# Browser Sa tracking in 0.55

Select **Sa** to follow changes with one relative offset, or choose **Keep one playing Sa** to transpose each section to the same target. Open **Original Sa** to jump to a marker, change a section, or add a marker at the position where the dialog opened. **Restore estimates** clears the manual timeline. Playback, the mixer, generated keys and tabla share this timeline. The browser pitch shifter supports two octaves either way. Beyond that limit the player uses an equivalent pitch class within range.

The worker measures the persistent spectrum every quarter second and combines it with the melody's held notes, phrase endings and fifths. It checks both changes in sustained anchors and shifts of the spectrum across multiple octaves. Eight-second windows, up to sixteen seconds of wider context and section-level checks reduce false changes. The player keeps one Sa for clips below sixteen seconds. Very short modulations and changes of mode with a common Sa can go unnoticed.

## Development checks

The Saraga track tonic rounded to a pitch class provides a reference for these clips. A correct tonic does not establish correct note or octave detection. Sources recur across rows.

| Audio | Previous | Current | Clips |
|---|---:|---:|---:|
| Single sam | 71 | 87 | 139 |
| Multiple sam | 126 | 141 | 182 |
| Unmetered | 31 | 33 | 67 |
| Extended | 24 | 27 | 37 |
| Full performances | 9 | 9 | 9 |

No section changes were emitted on these originals. There are no verified timestamps for natural key changes in this set. The new tracker leaves the absolute pitch lattice intact. The annotated harmonium passage still has 1,333 correct frames out of 1,944, including 127 missing predictions and zero exact octave errors among the predictions.

Run `node analysis-scale-test.mjs` for generated audio, worker and scheduling checks. To compare local recordings, pass a JSON manifest of pairs containing the mono 11,025 Hz Float32 PCM path and reference pitch class from C = 0. Set `SPLICE=1` to test artificial transitions. One test concatenates the first 10 or 18 seconds with a copy resampled up one to three semitones. A second test joins consecutive excerpts of equal length with different reference tonics. Timing requires exactly one detected change within a second of the join.

Across the first four rows, 272 of 425 transformed replays had the right interval and timing. Both tonic labels were correct on 171. Cuts to different performances were harder. Of 132 cuts, 28 had correct timing and 16 also had both labels right. These constructed tests cannot establish accuracy on live modulations.
