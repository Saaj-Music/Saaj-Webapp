"""Export the iPhone practice catalogue and one seekable CC BY 4.0 WAV bank.

Run locally with Python 3 and Xcode's Swift toolchain after changing the iOS scores.
No build tools are needed to run the checked-in static site.
"""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import wave

root = Path(__file__).resolve().parent
app = Path(os.environ.get("VISMAAD_IOS_ROOT",root.parent)) / "App"
if not (app / "Taals.swift").is_file():
    raise SystemExit("Set VISMAAD_IOS_ROOT to your iOS checkout to refresh the catalogue.")
assets = root / "assets/tabla"
assets.mkdir(parents=True, exist_ok=True)


def swift(name):
    return (app / (name + ".swift")).read_text()


source = swift("Taals").split("struct GuideCell:")[0] + """
struct PracticeError: Error { let text: String; init(_ text: String) {self.text = text} }
"""
for name in ["ClassicalTaalData", "KirtanTaalData", "TablaRepertoire"]:
    source += "\n" + swift(name) + "\n"
source += "let aliases:" + swift("TablaRepertoire").split("let aliases:")[1].split("let needle =")[0]
source += "let lines = " + swift("LehraPlayer").split("private static let lines = ")[1].split("// Intervals")[0].replace("static let melodies", "let melodies")
source += r"""
let all = TablaRepertoire.make(from: Taal.library)
var entries = [[String:Any]]()
var strokes = ["mutedta": [TablaStroke("mutedta").hand, TablaStroke("mutedta").action]]
for t in all {
    let patterns = t.patterns.map { ["name": $0.name, "cells": $0.cells, "playbackOnly": $0.playbackOnly] as [String:Any] }
    for p in t.patterns {
        for cell in p.cells {
            for bol in cell.lowercased().split(separator: " ") {
                let stroke = TablaStroke(String(bol))
                strokes[String(bol)] = [stroke.hand, stroke.action]
            }
        }
    }
    let entry: [String: Any] = ["name": t.name, "patterns": patterns, "unit": t.unit,
        "waves":t.waves,"divisions":t.divisions, "aliases": aliases[t.name.components(separatedBy:" · ")[0]] ?? ""]
    entries.append(entry)
}
let data = try JSONSerialization.data(withJSONObject: ["strokes":strokes, "entries":entries, "lines":lines,
   "melodies":melodies], options:[.sortedKeys])
print(String(decoding:data,as:UTF8.self))
"""
with tempfile.TemporaryDirectory() as d:
    path = Path(d) / "main.swift"
    path.write_text(source)
    data = json.loads(subprocess.check_output(["swift", "-module-cache-path", d + "/modules", str(path)]))

# Store each take at its original sample rate, preserving the two hands separately.
samples = app / "TablaSamples"
index = {}
with wave.open(str(assets / "strokes.wav"), "wb") as stream:
    stream.setparams((1, 2, 44100, 0, "NONE", ""))
    for path in sorted(samples.glob("bol_*.wav")):
        with wave.open(str(path)) as stem:
            assert stem.getparams()[:3] == (1, 2, 44100)
            index[path.stem[4:]] = [stream.tell(), stem.getnframes()]
            stream.writeframes(stem.readframes(stem.getnframes()))
            stream.writeframes(bytes(128))

credits = (samples / "tabla_attribution.txt").read_text()
(assets / "tabla_attribution.txt").write_text(
    credits.split("App file")[0] +
    "Web edition. The 65 takes below are packed without resampling into strokes.wav.\n\n" +
    "Practice performance bank" + credits.split("Practice performance bank")[1])
with (root / "tabla-data.js").open("w") as out:
    out.write("// Generated from the Swift repertoire by tabla-export.py.\n")
    for key, values in dict(**data, index=index).items():
        out.write("export const " + key + " = " + ("[\n" if type(values) is list else "{\n"))
        if type(values) is list:
            out.write(",\n".join("  " + json.dumps(v,ensure_ascii=False) for v in values) + "\n];\n")
        else:
            out.write(",\n".join("  " + json.dumps(k) + ": " + json.dumps(v,ensure_ascii=False) for k,v in values.items()) + "\n};\n")
print(len(data['entries']), "taals,", sum(len(t['patterns']) for t in data['entries']), "patterns,",len(index),"takes")
