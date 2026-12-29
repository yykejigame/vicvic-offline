// Vision measurements are ephemeral. Return mouth regions only, no images, identity templates or transcripts.
import Foundation
import AVFoundation
import Vision
import CoreGraphics

func round4(_ n:Double)->Double {return (n*10000).rounded()/10000}
func lip(_ f:VNFaceObservation,_ size:CGSize)->[Double]? {
    guard let lm=f.landmarks, let outer=lm.outerLips, let inner=lm.innerLips else {return nil}
    let box=f.boundingBox
    func convert(_ v:VNFaceLandmarkRegion2D)->[CGPoint] {
        v.normalizedPoints.map { CGPoint(x:(box.minX+$0.x*box.width)*size.width,y:(1-box.minY-$0.y*box.height)*size.height) }
    }
    let op=convert(outer), ip=convert(inner)
    guard let a=op.min(by:{$0.x<$1.x}),let b=op.max(by:{$0.x<$1.x}),ip.count>3 else {return nil}
    let theta=atan2(b.y-a.y,b.x-a.x), w=hypot(b.x-a.x,b.y-a.y)
    if abs(theta)>0.75 || w<9 || abs(f.yaw?.doubleValue ?? 0)>1.12{return nil}
    let x=ip.reduce(0){$0+$1.x}/CGFloat(ip.count)
    let y=ip.reduce(0){$0+$1.y}/CGFloat(ip.count)
    let vertical=ip.map{($0.y-y)*cos(theta)-($0.x-x)*sin(theta)}
    let height=(vertical.max() ?? 0)-(vertical.min() ?? 0)
    let values:[Double]=[Double(x/size.width),Double(y/size.height),Double(w/size.width),Double(theta),Double(height/w)]
    return values.allSatisfy{$0.isFinite} ? values.map(round4) : nil
}
func regions(_ buffer:CVPixelBuffer,_ transform:CGAffineTransform)->[[Double]]{
    let size=CGSize(width:CVPixelBufferGetWidth(buffer),height:CVPixelBufferGetHeight(buffer))
    let q=VNDetectFaceLandmarksRequest()
    let handler=VNImageRequestHandler(cvPixelBuffer:buffer,orientation:.up,options:[:])
    if (try? handler.perform([q]))==nil{return []}
    return (q.results ?? []).filter{$0.confidence>0.4 && $0.boundingBox.width>0.045}
        .sorted{$0.boundingBox.width > $1.boundingBox.width}.prefix(4)
        .compactMap{lip($0,size)}.sorted{$0[0]<$1[0]}
}
let ranged=CommandLine.arguments.count==4
guard ranged || CommandLine.arguments.count==2 else {exit(2)}
let url=URL(fileURLWithPath:CommandLine.arguments[1])
let asset=AVURLAsset(url:url,options:[AVURLAssetPreferPreciseDurationAndTimingKey:true])
guard let track=try await asset.loadTracks(withMediaType:.video).first else {exit(3)}
let duration=try await asset.load(.duration)
let fps=Double(try await track.load(.nominalFrameRate))
let size=try await track.load(.naturalSize)
let transform=try await track.load(.preferredTransform)
let begin=ranged ? Double(CommandLine.arguments[2]) ?? -1 : 0
let length=ranged ? Double(CommandLine.arguments[3]) ?? -1 : duration.seconds
guard duration.seconds.isFinite && duration.seconds<=601 && begin.isFinite && begin>=0 &&
    length.isFinite && length>0 && length<=32 && begin+length<=duration.seconds+0.035 &&
    fps.isFinite && fps>=1 && fps<=120 && size.width<=4096 && size.height<=4096 && transform.isIdentity else {exit(4)}
let hasAudio=try await !asset.loadTracks(withMediaType:.audio).isEmpty
let reader=try AVAssetReader(asset:asset)
if ranged {
    reader.timeRange=CMTimeRange(start:CMTime(seconds:begin,preferredTimescale:60000),
                                 duration:CMTime(seconds:length,preferredTimescale:60000))
}
let output=AVAssetReaderTrackOutput(track:track,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:Int(kCVPixelFormatType_32BGRA)])
output.alwaysCopiesSampleData=false
guard reader.canAdd(output) else {exit(5)}
reader.add(output)
guard reader.startReading() else {exit(6)}
let strideN=max(1,Int((fps/(ranged ? 30.0 : 15.0)).rounded()))
var samples=[[String:Any]](),index=0
while let sample=output.copyNextSampleBuffer(){
    if index % strideN==0, let buffer=CMSampleBufferGetImageBuffer(sample) {
        let time=CMSampleBufferGetPresentationTimeStamp(sample).seconds-begin
        if time.isFinite && time>=0 && time<length {
            let mouths=autoreleasepool{regions(buffer,transform)}
            samples.append(["ms":Int((time*1000).rounded()),"mouths":mouths])
        }
    }
    index += 1
}
guard reader.status == .completed && !samples.isEmpty else {exit(7)}
let result:[String:Any]=["duration":round4(length),"fps":round4(fps),"audio":hasAudio,"frames":index,"width":Int(size.width),"height":Int(size.height),"samples":samples]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:result))
