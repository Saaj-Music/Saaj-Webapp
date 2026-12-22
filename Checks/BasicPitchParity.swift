// An optional macOS cross-check. Run via node Checks/BasicPitch.mjs --ios=../
// The iPhone's normal AVFoundation and InstrumentLesson code read the exact
// same PCM fixture as the web tests. Keep its own thresholds and times.
import AVFoundation
import CoreML
import Foundation

@main
enum BasicPitchParity {
    static func main() async throws {
        let args = CommandLine.arguments
        let url = URL(fileURLWithPath: args[1])
        let models = URL(fileURLWithPath: args[2])
        let frames = URL(fileURLWithPath: args[3])
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
            throw PracticeError("Missing audio fixture")
        }
        let duration = try await asset.load(.duration).seconds
        let count = Int((duration * 22050).rounded())
        let lesson = try await InstrumentLesson.analyze(url: url, range: 0..<duration, modelURL: models)
        let config = MLModelConfiguration()
        config.computeUnits = .cpuOnly
        let net = try MLModel(contentsOf: models, configuration: config)
        var raw = Data()
        for start in stride(from: 0, to: count, by: 142 * 256) {
            let samples = try Media.samples(asset, track: track, start: start - 15 * 256, total: count,
                                            count: 43844, rate: 22050, channels: 1)
            let input = try MLMultiArray(shape: [1,43844,1], dataType: .float32)
            samples.withUnsafeBytes { input.dataPointer.copyMemory(from: $0.baseAddress!, byteCount: $0.count) }
            let features = try MLDictionaryFeatureProvider(dictionary: ["input_2":input])
            let output = try await net.prediction(from: features)
            for key in ["Identity_1", "Identity_2"] {
                let matrix = output.featureValue(for: key)!.multiArrayValue!
                let ptr = matrix.dataPointer.assumingMemoryBound(to: Float.self)
                let s = matrix.strides.map(\.intValue)
                var values = [Float]()
                for t in 0..<172 {
                    for f in 0..<88 { values.append(ptr[t*s[1]+f*s[2]]) }
                }
                values.withUnsafeBytes { raw.append(contentsOf:$0) }
            }
        }
        try raw.write(to: frames)
        let data = try JSONEncoder().encode(["notes":lesson.sounding, "lead":lesson.melody])
        FileHandle.standardOutput.write(data)
    }
}
