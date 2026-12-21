// 用 macOS Vision 识别图片文字，每行输出一段识别结果。用法：ocr <图片路径>...
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
  guard let image = NSImage(contentsOfFile: path),
        let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    print("\(path)\t")
    continue
  }
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = ["zh-Hans"]
  request.usesLanguageCorrection = false
  try? VNImageRequestHandler(cgImage: cg).perform([request])
  let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
  print("\(path)\t\(text.replacingOccurrences(of: "\t", with: " "))")
}
