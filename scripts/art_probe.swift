// Local only. One UTF-8 line (optional sign), then image bytes. Never export OCR text.
import Foundation
import Vision
import ImageIO

func canonical(_ s: String) -> String {
    let raw = s.precomposedStringWithCompatibilityMapping.lowercased()
    return String(raw.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })
}
func rect(_ r: CGRect) -> [Double] {
    [Double(r.minX), Double(1-r.maxY), Double(r.width), Double(r.height)]
}
let input = FileHandle.standardInput.readDataToEndOfFile()
guard input.count < 40*1024*1024, let nl = input.firstIndex(of: 10), nl < 256 else { exit(2) }
let sign = canonical(String(decoding:input[..<nl], as:UTF8.self))
let bytes = input.subdata(in:(nl+1)..<input.count)
guard let src = CGImageSourceCreateWithData(bytes as CFData,nil),
      let image = CGImageSourceCreateThumbnailAtIndex(src,0,[
        kCGImageSourceCreateThumbnailFromImageAlways:true,
        kCGImageSourceCreateThumbnailWithTransform:true,
        kCGImageSourceThumbnailMaxPixelSize:2048] as CFDictionary) else {exit(3)}
var result:[String:Any] = [:]
let handler = VNImageRequestHandler(cgImage:image)
let faces = VNDetectFaceRectanglesRequest()
if (try? handler.perform([faces])) != nil {
    result["faces"] = (faces.results ?? []).filter { $0.confidence >= 0.45 && $0.boundingBox.width > 0.035 }.prefix(12).map { rect($0.boundingBox) }
}
let hands = VNDetectHumanHandPoseRequest()
hands.maximumHandCount = 6
if (try? handler.perform([hands])) != nil {
    result["hands"] = (hands.results ?? []).filter { observation in
        guard let points = try? observation.recognizedPoints(.all) else {return false}
        return points.values.filter { $0.confidence >= 0.3 }.count >= 6
    }.count
}
let ocr = VNRecognizeTextRequest()
ocr.recognitionLevel = .accurate
ocr.usesLanguageCorrection = false
ocr.recognitionLanguages = ["zh-Hans","en-US"]
if (try? handler.perform([ocr])) != nil {
    var matches=0, signs=0, repeats=0, right=0, rightMatches=0
    var seen=Set<String>()
    for item in ocr.results ?? [] {
        let box=item.boundingBox
        guard box.midY > 0.32, box.height > 0.011, let best=item.topCandidates(1).first, best.confidence >= 0.30 else {continue}
        let s=canonical(best.string)
        guard s.count >= 2, s.rangeOfCharacter(from:.letters) != nil else {continue}
        let isName = !sign.isEmpty && s.contains(sign)
        if isName { matches += 1; if box.midX > 0.59 {rightMatches += 1} }
        if !seen.insert(s).inserted { repeats += 1 }
        signs += 1
        if box.midX > 0.59 {right += 1}
    }
    result["text"] = ["matches":matches,"repeated":repeats,"lines":signs,"right":right,"rightMatches":rightMatches]
}
guard let data = try? JSONSerialization.data(withJSONObject:result) else {exit(4)}
FileHandle.standardOutput.write(data)
