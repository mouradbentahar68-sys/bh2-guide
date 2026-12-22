// macOS Vision OCR helper with normalized top-left bounding boxes and optional ROI upscaling/filtering.
// Build: swiftc -O tools/ocr/vision-json.swift -o cache/vision-json
// Usage:
//   vision-json <image1> [image2 ...]
//   vision-json --batch   (reads JSON array of jobs from stdin)
//
// Batch job JSON schema:
//   {
//     "id": "optional-id",
//     "path": "/abs/path/to/image.png",
//     "crops": [
//       {
//         "key": "weaponAttack",
//         "x": 0.28, "y": 0.30, "w": 0.16, "h": 0.06,
//         "scale": 3.0,
//         "filter": "none" | "white" | "orange",
//         "languages": ["en-US", "zh-Hans"]
//       }
//     ]
//   }
// If "crops" is omitted or empty, performs full-frame OCR with ["zh-Hans", "en-US"].

import Foundation
import Vision
import CoreGraphics
import ImageIO

struct CropSpec: Decodable {
  let key: String
  let x: Double
  let y: Double
  let w: Double
  let h: Double
  let scale: Double?
  let filter: String?
  let languages: [String]?
  let fast: Bool?
}

struct JobSpec: Decodable {
  let id: String?
  let path: String
  let crops: [CropSpec]?
  let languages: [String]?
  let fast: Bool?
}

struct BoxOut: Encodable {
  let x: Double
  let y: Double
  let w: Double
  let h: Double
}

struct ObsOut: Encodable {
  let text: String
  let confidence: Float
  let box: BoxOut
}

struct CropResultOut: Encodable {
  let key: String
  let observations: [ObsOut]
}

struct JobResultOut: Encodable {
  let id: String?
  let path: String
  let width: Int
  let height: Int
  let error: String?
  let observations: [ObsOut]?
  let crops: [CropResultOut]?
}

func loadCGImage(path: String) -> CGImage? {
  let url = URL(fileURLWithPath: path)
  guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func preprocessCrop(_ cg: CGImage, crop: CropSpec) -> CGImage? {
  let imgW = Double(cg.width)
  let imgH = Double(cg.height)
  let cx = max(0, min(imgW - 1, floor(crop.x * imgW)))
  let cy = max(0, min(imgH - 1, floor(crop.y * imgH)))
  let cw = max(1, min(imgW - cx, ceil(crop.w * imgW)))
  let ch = max(1, min(imgH - cy, ceil(crop.h * imgH)))
  let rect = CGRect(x: cx, y: cy, width: cw, height: ch)
  guard let cropped = cg.cropping(to: rect) else { return nil }

  let scale = max(1.0, min(6.0, crop.scale ?? 1.0))
  let filterMode = crop.filter ?? "none"
  let outW = Int(round(Double(cropped.width) * scale))
  let outH = Int(round(Double(cropped.height) * scale))
  if scale == 1.0 && filterMode == "none" {
    return cropped
  }

  let colorSpace = CGColorSpaceCreateDeviceRGB()
  let bytesPerPixel = 4
  let bytesPerRow = outW * bytesPerPixel
  var data = [UInt8](repeating: 0, count: outH * bytesPerRow)

  guard let ctx = CGContext(
    data: &data,
    width: outW,
    height: outH,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else {
    return cropped
  }
  ctx.interpolationQuality = .high
  ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: outW, height: outH))

  if filterMode == "white" {
    // Isolate bright neutral white HUD text while suppressing colored VFX (red damage numbers, blue beams).
    // Output dark text on light background for clean Vision recognition.
    let count = outW * outH
    for i in 0..<count {
      let idx = i * 4
      let r = Int(data[idx])
      let g = Int(data[idx + 1])
      let b = Int(data[idx + 2])
      let mn = min(r, min(g, b))
      let mx = max(r, max(g, b))
      let chroma = mx - mn
      // Neutral white score: high min channel, low chroma.
      let rawScore = Double(mn) - 0.85 * Double(chroma)
      // Smooth contrast ramp centered around HUD white text threshold.
      let norm = max(0.0, min(1.0, (rawScore - 115.0) / 105.0))
      let inv = UInt8(max(0, min(255, Int(round((1.0 - norm) * 255.0)))))
      data[idx] = inv
      data[idx + 1] = inv
      data[idx + 2] = inv
      data[idx + 3] = 255
    }
  } else if filterMode == "orange" {
    // Isolate BH2 warm orange/gold ammo digits (high R, medium G, low B) on light silver/gray bar.
    let count = outW * outH
    for i in 0..<count {
      let idx = i * 4
      let r = Int(data[idx])
      let g = Int(data[idx + 1])
      let b = Int(data[idx + 2])
      let warm = Double(r - b)
      let score = warm > 45 && r > 160 && g > 70 ? min(1.0, (warm - 45.0) / 110.0) : 0.0
      let inv = UInt8(max(0, min(255, Int(round((1.0 - score) * 255.0)))))
      data[idx] = inv
      data[idx + 1] = inv
      data[idx + 2] = inv
      data[idx + 3] = 255
    }
  }

  return ctx.makeImage() ?? cropped
}

func recognize(_ cg: CGImage, languages: [String], fast: Bool) -> [ObsOut] {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = fast ? .fast : .accurate
  request.recognitionLanguages = languages
  request.usesLanguageCorrection = false
  request.minimumTextHeight = 0.008
  do {
    try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])
  } catch {
    return []
  }
  let results = request.results ?? []
  var out: [ObsOut] = []
  out.reserveCapacity(results.count)
  for obs in results {
    guard let top = obs.topCandidates(1).first else { continue }
    let bb = obs.boundingBox
    // Convert Vision bottom-left normalized rect to top-left normalized rect.
    let box = BoxOut(
      x: Double(bb.origin.x),
      y: Double(1.0 - bb.origin.y - bb.size.height),
      w: Double(bb.size.width),
      h: Double(bb.size.height)
    )
    out.append(ObsOut(text: top.string, confidence: top.confidence, box: box))
  }
  return out
}

func runJob(_ job: JobSpec) -> JobResultOut {
  guard let cg = loadCGImage(path: job.path) else {
    return JobResultOut(
      id: job.id, path: job.path, width: 0, height: 0,
      error: "Failed to load image", observations: nil, crops: nil
    )
  }
  if let crops = job.crops, !crops.isEmpty {
    var cropOuts: [CropResultOut] = []
    cropOuts.reserveCapacity(crops.count)
    for crop in crops {
      if let sub = preprocessCrop(cg, crop: crop) {
        let langs = crop.languages ?? ["en-US", "zh-Hans"]
        let obs = recognize(sub, languages: langs, fast: crop.fast ?? false)
        cropOuts.append(CropResultOut(key: crop.key, observations: obs))
      } else {
        cropOuts.append(CropResultOut(key: crop.key, observations: []))
      }
    }
    return JobResultOut(
      id: job.id, path: job.path, width: cg.width, height: cg.height,
      error: nil, observations: nil, crops: cropOuts
    )
  } else {
    let langs = job.languages ?? ["zh-Hans", "en-US"]
    let obs = recognize(cg, languages: langs, fast: job.fast ?? false)
    return JobResultOut(
      id: job.id, path: job.path, width: cg.width, height: cg.height,
      error: nil, observations: obs, crops: nil
    )
  }
}

let args = Array(CommandLine.arguments.dropFirst())
let encoder = JSONEncoder()
encoder.outputFormatting = [.withoutEscapingSlashes]

if args.first == "--batch" {
  let inputData = FileHandle.standardInput.readDataToEndOfFile()
  do {
    let jobs = try JSONDecoder().decode([JobSpec].self, from: inputData)
    let results = jobs.map(runJob)
    let outData = try encoder.encode(results)
    FileHandle.standardOutput.write(outData)
    FileHandle.standardOutput.write(Data([0x0a]))
  } catch {
    let msg = "{\"error\":\"\(error.localizedDescription.replacingOccurrences(of: "\"", with: "\\\""))\"}\n"
    FileHandle.standardError.write(Data(msg.utf8))
    exit(1)
  }
} else if !args.isEmpty {
  let jobs = args.map { JobSpec(id: nil, path: $0, crops: nil, languages: nil, fast: nil) }
  let results = jobs.map(runJob)
  if let outData = try? encoder.encode(results) {
    FileHandle.standardOutput.write(outData)
    FileHandle.standardOutput.write(Data([0x0a]))
  }
} else {
  let usage = "Usage: vision-json <image1> [image2 ...] | vision-json --batch\n"
  FileHandle.standardError.write(Data(usage.utf8))
  exit(1)
}
