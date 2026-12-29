// Local continuity, not face identification. No names, image crops, landmarks or
// descriptor vectors leave this process. Compare only to the supplied shot reference.
import Foundation
import AVFoundation
import Vision
import ImageIO
import CoreGraphics

func still(_ url: URL) -> CGImage? {
    guard let s = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let opts: [CFString:Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
        kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:1280]
    return CGImageSourceCreateThumbnailAtIndex(s,0,opts as CFDictionary)
}
func number(_ x: Double) -> Double { (x*1000).rounded()/1000 }
struct Patch {
    let box: CGRect
    let print: VNFeaturePrintObservation?
    let rgb: [Double]?
}
func feature(_ image: CGImage) -> VNFeaturePrintObservation? {
    guard #available(macOS 14.0, *) else { return nil }
    let r=VNGenerateImageFeaturePrintRequest()
    r.revision=VNGenerateImageFeaturePrintRequestRevision2
    r.imageCropAndScaleOption = .scaleFill
    do { try VNImageRequestHandler(cgImage:image,options:[:]).perform([r]) }
    catch { return nil }
    return r.results?.first as? VNFeaturePrintObservation
}
func cloth(_ input:CGImage?) -> [Double]? {
    guard let image=input else{return nil}
    var raw=[UInt8](repeating:0,count:9*12*4)
    raw.withUnsafeMutableBytes { mem in
        let ctx=CGContext(data:mem.baseAddress,width:9,height:12,bitsPerComponent:8,bytesPerRow:36,
             space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.interpolationQuality = .medium
        ctx.draw(image,in:CGRect(x:0,y:0,width:9,height:12))
    }
    return (0..<3).map { ch in
        let pixels=stride(from:ch,to:raw.count,by:4).map{raw[$0]}.sorted()
        return Double(pixels[pixels.count/2])/255
    }
}
func inspect(_ image:CGImage) -> [Patch] {
    let req=VNDetectFaceRectanglesRequest()
    do { try VNImageRequestHandler(cgImage:image,options:[:]).perform([req]) }
    catch { return [] }
    let w=CGFloat(image.width), h=CGFloat(image.height)
    let full=CGRect(x:0,y:0,width:w,height:h)
    let found=(req.results ?? []).filter{$0.confidence >= 0.45 && $0.boundingBox.width*w>=28 && $0.boundingBox.height*h>=30}
    return found.sorted{$0.boundingBox.midX < $1.boundingBox.midX}.prefix(5).map { face in
        let b=face.boundingBox
        let x=b.midX*w, y=(1-b.maxY)*h, width=b.width*w, height=b.height*h
        let head=CGRect(x:x-width*0.73,y:y-height*0.48,width:width*1.46,height:height*1.66).integral.intersection(full)
        let coat=CGRect(x:x-width*0.92,y:y+height*1.24,width:width*1.84,height:height*0.93).integral.intersection(full)
        let f=image.cropping(to:head).flatMap{feature($0)}
        let colour=coat.height>height*0.55 ? cloth(image.cropping(to:coat)):nil
        return Patch(box:b,print:f,rgb:colour)
    }
}
func delta(_ ref:Patch, _ now:Patch)->[Double]{
    var dist:Float = -1
    if let a=ref.print,let b=now.print{
        do{try a.computeDistance(&dist,to:b)}catch{dist = -1}
    }
    var rgb = -1.0
    if let l=ref.rgb,let r=now.rgb{rgb=zip(l,r).map{abs($0.0-$0.1)}.reduce(0,+)/3}
    return [number(Double(dist)),number(rgb)]
}
func position(_ row:Patch)->[Double]{
    let b=row.box
    return [Double(b.midX),Double(1-b.midY),Double(b.width),Double(b.height)].map(number)
}
let args=CommandLine.arguments
guard args.count==4,["still","clip"].contains(args[1]),
      let reference=still(URL(fileURLWithPath:args[2])) else{exit(2)}
let template=inspect(reference)
let url=URL(fileURLWithPath:args[3])
var samples=[[String:Any]]()
func record(_ im:CGImage,_ ms:Int) {
    let live=inspect(im)
    let metric=live.map{f in template.map{delta($0,f)}}
    samples.append(["ms":ms,"boxes":live.map(position),"distances":metric])
}
if args[1]=="still"{
    guard let image=still(url) else{exit(3)}
    record(image,0)
    // For speaking setups prove lip landmark visibility at the chosen anchor.
    // Only boolean flags in actor order leave Vision.
    let request=VNDetectFaceLandmarksRequest()
    if (try? VNImageRequestHandler(cgImage:image,options:[:]).perform([request])) != nil {
        let faces=(request.results ?? []).filter{$0.confidence>=0.45 && $0.boundingBox.width*CGFloat(image.width)>=28 && $0.boundingBox.height*CGFloat(image.height)>=30}
        samples[0]["visible"]=faces.sorted{$0.boundingBox.midX < $1.boundingBox.midX}.map{ f -> Bool in
            guard abs(f.yaw?.doubleValue ?? 0)<1.05,let lips=f.landmarks?.outerLips,
                (f.landmarks?.innerLips?.pointCount ?? 0)>=4 else{return false}
            let xs=lips.normalizedPoints.map{$0.x}
            return ((xs.max() ?? 0)-(xs.min() ?? 0))*f.boundingBox.width*CGFloat(image.width)>=12
        }
    }
}else{
    let asset=AVURLAsset(url:url,options:[AVURLAssetPreferPreciseDurationAndTimingKey:true])
    let duration=try await asset.load(.duration)
    guard let video=try await asset.loadTracks(withMediaType:.video).first,
      duration.seconds.isFinite,duration.seconds>0,duration.seconds<=33 else{exit(4)}
    let size=try await video.load(.naturalSize)
    guard size.width<=4096,size.height<=4096 else{exit(5)}
    let gen=AVAssetImageGenerator(asset:asset)
    gen.appliesPreferredTrackTransform=true
    gen.maximumSize=CGSize(width:1024,height:1024)
    gen.requestedTimeToleranceBefore=CMTime(seconds:0.04,preferredTimescale:600)
    gen.requestedTimeToleranceAfter=gen.requestedTimeToleranceBefore
    let last=max(0,duration.seconds-0.06)
    for n in 0...Int(ceil(last*4)){
        let sec=min(last,Double(n)*0.25)
        if let result=try? await gen.image(at:CMTime(seconds:sec,preferredTimescale:600)){
            autoreleasepool {record(result.image,Int((result.actualTime.seconds*1000).rounded()))}
        }else{samples.append(["ms":Int(sec*1000),"boxes":[],"distances":[]])}
    }
}
let out:[String:Any]=["reference":template.map(position),"samples":samples]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:out))
