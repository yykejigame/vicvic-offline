// Offline review only. Never persist sampled frames, faces or joint coordinates.
// Usage: VicVicMotionProbe video.mp4 [first.jpg] [last.jpg]
import Foundation
import AVFoundation
import Vision
import ImageIO

let w = 88, h = 144, count = w*h
func gray(_ image: CGImage) -> [UInt8] {
    var data = [UInt8](repeating:0, count:count)
    data.withUnsafeMutableBytes { ptr in
        let ctx = CGContext(data:ptr.baseAddress,width:w,height:h,bitsPerComponent:8,
            bytesPerRow:w,space:CGColorSpaceCreateDeviceGray(),bitmapInfo:CGImageAlphaInfo.none.rawValue)!
        ctx.interpolationQuality = .medium
        ctx.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
    }
    return data
}
func imageData(_ name:String) -> [UInt8]? {
    guard !name.isEmpty, let s=CGImageSourceCreateWithURL(URL(fileURLWithPath:name) as CFURL,nil),
        let photo=CGImageSourceCreateThumbnailAtIndex(s,0,[
            kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,
            kCGImageSourceThumbnailMaxPixelSize:512] as CFDictionary) else {return nil}
    return gray(photo)
}
func mae(_ a:[UInt8],_ b:[UInt8]) -> Double {
    var total=0
    for i in 0..<count { total += abs(Int(a[i])-Int(b[i])) }
    return Double(total)/Double(count)
}
func rounded(_ n:Double) -> Double { (n*100).rounded()/100 }
// Fit small whole-frame pan / zoom first. Residual motion is a screening signal,
// not proof that an individual action was performed.
func movement(_ a:[UInt8],_ b:[UInt8]) -> [Double] {
    var cost=Int.max, tx=0, ty=0, scale=1.0
    for z in [1.0,0.985,1.015,0.966,1.034,0.94,1.06] {
        let xMap=(0..<w).map{Int((Double($0-w/2)*z).rounded())+w/2}
        let yMap=(0..<h).map{Int((Double($0-h/2)*z).rounded())+h/2}
        for dy in -5...5 {
            for dx in -4...4 {
                var d=0
                for y in stride(from:11,to:h-11,by:4){
                    let row=(yMap[y]+dy)*w+dx
                    for x in stride(from:8,to:w-8,by:4) {
                        d += min(36,abs(Int(a[row+xMap[x]])-Int(b[y*w+x])))
                    }
                }
                if d<cost { cost=d; tx=dx; ty=dy; scale=z }
            }
        }
    }
    var changed=0, diff=0, n=0
    for y in 11..<(h-11) {
        let yy=Int((Double(y-h/2)*scale).rounded())+h/2+ty
        for x in 8..<(w-8) {
            let xx=Int((Double(x-w/2)*scale).rounded())+w/2+tx
            let d=abs(Int(a[yy*w+xx])-Int(b[y*w+x]))
            diff += d; n += 1
            if d>18 {changed += 1}
        }
    }
    return [rounded(mae(a,b)),rounded(Double(diff)/Double(n)),rounded(Double(changed)*100/Double(n))]
}
func observe(_ image:CGImage) -> [String:Int] {
    let faces=VNDetectFaceRectanglesRequest(),hands=VNDetectHumanHandPoseRequest()
    hands.maximumHandCount=6
    let request=VNImageRequestHandler(cgImage:image)
    var r:[String:Int]=[:]
    if (try? request.perform([faces])) != nil {
        r["faces"]=(faces.results ?? []).filter{$0.confidence>0.45 && $0.boundingBox.width>0.04}.count
    }
    if (try? request.perform([hands])) != nil {
        r["hands"]=(hands.results ?? []).filter{ hand in
            guard let p=try? hand.recognizedPoints(.all) else {return false}
            return p.values.filter{$0.confidence>=0.3}.count>=6
        }.count
    }
    return r
}
guard CommandLine.arguments.count>=2 else {exit(2)}
let url=URL(fileURLWithPath:CommandLine.arguments[1])
let video=AVURLAsset(url:url,options:[AVURLAssetPreferPreciseDurationAndTimingKey:true])
guard let track=try await video.loadTracks(withMediaType:.video).first else{exit(3)}
let duration=try await video.load(.duration)
let rate=try await track.load(.nominalFrameRate)
let hasAudio=try await !video.loadTracks(withMediaType:.audio).isEmpty
let sec=duration.seconds, fps=Double(rate)
guard sec.isFinite && sec>0.2 && sec<=65 && fps.isFinite && fps>0 else{exit(4)}
let dimensions=try await track.load(.naturalSize)
let transform=try await track.load(.preferredTransform)
let size=dimensions.applying(transform)
// For handoff review keep only anonymous aggregate evidence, not landmarks.
// Separation is a framing cue, never proof that either person owns a prop.
let settle=CommandLine.arguments.count==3 && CommandLine.arguments[2]=="--settle"
if CommandLine.arguments.count==3 && (CommandLine.arguments[2]=="--handoff" || settle) {
    guard sec<=19 && transform.isIdentity && fps<=60 && size.width<=1920 && size.height<=2560 else {exit(6)}
    let reader=try AVAssetReader(asset:video)
    let output=AVAssetReaderTrackOutput(track:track,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:Int(kCVPixelFormatType_32BGRA)])
    output.alwaysCopiesSampleData=false
    guard reader.canAdd(output) else {exit(7)}
    reader.add(output)
    guard reader.startReading() else {exit(8)}
    let every=max(1,Int((fps/10).rounded()))
    var rows=[[String:Double]](),n=0
    while let sample=output.copyNextSampleBuffer(){
        defer { n += 1 }
        if n % every != 0 && (!settle || Double(n)/fps < sec-0.65) {continue}
        guard let pixel=CMSampleBufferGetImageBuffer(sample) else {continue}
        autoreleasepool {
            let hands=VNDetectHumanHandPoseRequest(),faces=VNDetectFaceRectanglesRequest()
            hands.maximumHandCount=4
            let handler=VNImageRequestHandler(cvPixelBuffer:pixel,orientation:.up,options:[:])
            var metrics=[String:Double](dictionaryLiteral:("frame",Double(n)))
            if (try? handler.perform([faces])) != nil{
                let visible=(faces.results ?? []).filter{$0.confidence>0.45 && $0.boundingBox.width>0.04}
                metrics["faces"]=Double(visible.count)
                if let biggest=visible.map({$0.boundingBox.height}).max(){metrics["scale"]=rounded(Double(biggest)*100)}
            }
            if (try? handler.perform([hands])) != nil {
                let tips=[[CGPoint]]((hands.results ?? []).compactMap { h -> [CGPoint]? in
                    guard let points=try? h.recognizedPoints(.all) else{return nil}
                    let names:[VNHumanHandPoseObservation.JointName]=[.thumbTip,.indexTip,.middleTip,.ringTip,.littleTip]
                    let pts=names.compactMap{j -> CGPoint? in
                        guard let p=points[j],p.confidence>0.38 else{return nil}
                        return CGPoint(x:p.location.x,y:p.location.y*size.height/size.width)
                    }
                    return pts.count>=2 ? pts:nil
                })
                metrics["hands"]=Double(tips.count)
                if settle {
                    let boxes=(faces.results ?? []).filter{$0.confidence>0.45 && $0.boundingBox.width>0.04}.map{$0.boundingBox}
                    let near=tips.filter { group in
                        group.contains { tip in
                            let point=CGPoint(x:tip.x,y:tip.y*size.width/size.height)
                            return boxes.contains { $0.insetBy(dx:-0.025,dy:-0.02).contains(point) }
                        }
                    }
                    metrics["nearFace"]=Double(near.count)
                }
                if tips.count>=2 {
                    var minGap=Double.infinity
                    for i in 0..<(tips.count-1){for j in (i+1)..<tips.count{
                        for a in tips[i]{for b in tips[j]{minGap=min(minGap,Double(hypot(a.x-b.x,a.y-b.y)))}}
                    }}
                    if minGap.isFinite{metrics["gap"]=rounded(minGap*100)}
                }
            }
            rows.append(metrics)
        }
    }
    guard reader.status == .completed && !rows.isEmpty else{exit(9)}
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:rows))
    exit(0)
}
let decoder=AVAssetImageGenerator(asset:video)
decoder.appliesPreferredTrackTransform=true
decoder.maximumSize=CGSize(width:608,height:608)
decoder.requestedTimeToleranceAfter=CMTime(seconds:0.045,preferredTimescale:600)
decoder.requestedTimeToleranceBefore=CMTime(seconds:0.045,preferredTimescale:600)
var last=[UInt8](),first=[UInt8]()
var samples=[[Double]](),detectors=[[String:Int]]()
let step=Int(ceil(sec*4))
for n in 0...step {
    let target=max(0,min(Double(n)/4,sec-1.0/fps))
    guard let frame=try? await decoder.image(at:CMTime(seconds:target,preferredTimescale:600)) else {continue}
    autoreleasepool {
        let image=frame.image, actual=frame.actualTime
        let pixels=gray(image)
        if first.isEmpty {first=pixels}
        if !last.isEmpty {samples.append([rounded(actual.seconds)]+movement(last,pixels))}
        if n==0 || n%4==0 || n==step {
            var info=observe(image)
            info["ms"]=Int((actual.seconds*1000).rounded())
            detectors.append(info)
        }
        last=pixels
    }
}
guard samples.count>0 else {exit(5)}
var result:[String:Any]=["seconds":rounded(sec),"fps":rounded(fps),"width":Int(abs(size.width)),
    "height":Int(abs(size.height)),"audio":hasAudio,
    "samples":samples,"detections":detectors]
if CommandLine.arguments.count>2, let x=imageData(CommandLine.arguments[2]) {result["startError"]=rounded(mae(first,x))}
if CommandLine.arguments.count>3, let x=imageData(CommandLine.arguments[3]) {result["endError"]=rounded(mae(last,x))}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:result))
