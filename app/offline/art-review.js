'use strict';
const path=require('node:path');
const {execFile}=require('node:child_process');
const fs=require('node:fs');

// Deliberately not a biometric identifier. Vision returns boxes and counts only.
// Use a bundled, signed binary, never a path supplied by a project or a request.
function vision(bytes,shop){
  if(process.platform!=='darwin'||!process.resourcesPath||bytes.length>=39*1024*1024)return {};
  const bin=path.resolve(process.resourcesPath,'..','Helpers','VicVicArtProbe');
  if(!fs.existsSync(bin))return {};
  return new Promise(resolve=>{
    const child=execFile(bin,[],{timeout:15000,maxBuffer:16384,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}},(err,out)=>{
      if(err)return resolve({});
      try{resolve(JSON.parse(out))}catch{resolve({})}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(Buffer.concat([Buffer.from(shop+'\n'),bytes]));
  });
}
function pixels(bgra,w,h,faces=[]){
  const n=w*h;
  if(!n||bgra.length!==n*4)throw Error('decode');
  const y=new Uint8Array(n);
  let shadow=0,high=0,sum=0,neon=0,hot=0,visible=0;
  const bins=new Map();
  for(let i=0;i<n;i++){
    const j=i*4,b=bgra[j],g=bgra[j+1],r=bgra[j+2];
    const l=Math.round(0.2126*r+0.7152*g+0.0722*b);
    y[i]=l;
    if(bgra[j+3]<128)continue;
    visible++;sum+=l;
    shadow+=Number(l<40);high+=Number(l>248);
    // Colourful emissive clusters in the upper background, not ordinary warm wood.
    if(i/n<0.68&&Math.max(r,g,b)>200&&b>157&&Math.max(g,r)>138&&Math.min(g,r)<132&&Math.abs(g-r)>75){
      const bin=Math.floor(i%w/10)+':'+Math.floor(i/w/10);
      bins.set(bin,(bins.get(bin)||0)+1);
      hot=Math.max(hot,bins.get(bin));neon++;
    }
  }
  if(!visible)throw Error('empty');
  const region=([x,top,width,height])=>{
    let count=0,total=0;
    for(let row=Math.max(0,Math.floor(top*h));row<Math.min(h,Math.ceil((top+height)*h));row++){
      for(let col=Math.max(0,Math.floor(x*w));col<Math.min(w,Math.ceil((x+width)*w));col++){
        total+=y[row*w+col];count++;
      }
    }
    return count?Math.round(total/count):null;
  };
  return {mean:Math.round(sum/visible),middle:region([.15,.27,.70,.5]),
    shadowPct:Math.round(shadow/visible*1000)/10,clippedPct:Math.round(high/visible*1000)/10,
    neonRisk:hot>=9&&neon>Math.max(16,visible*0.0007),
    faceLight:faces.map(region).filter(Number.isFinite)};
}
function rate(stats,detection,style,count,prev,actors=[]){
  const flags=[],manual=['核对角色面貌、穿戴和手中道具','核对视线、接触动作及窗外布景'];
  const [low,high]=style.range;
  if(stats.mean<low||stats.middle<low-5||stats.shadowPct>44)flags.push('画面偏暗，建议增加前侧补光');
  if(stats.mean>high||stats.clippedPct>9)flags.push('高光过强，注意白衣和纸张纹理');
  if(stats.faceLight.some(y=>y<Math.max(65,low-21)))flags.push('面部可能欠曝');
  if(Number.isFinite(prev)&&Math.abs(stats.mean-prev)>36)flags.push('与上镜亮度差较大');
  if(style.profile.banNeon&&stats.neonRisk)flags.push('上方高饱和亮色聚集，检查灯牌与反射');
  const ocr=detection.text;
  if(!ocr)manual.push('本机文字检测不可用，请核对招牌');
  else if(style.profile.signMode!=='free'){
    if(ocr.matches>1||ocr.repeated>0)flags.push('疑似店名或文字重复');
    if(style.profile.signMode==='hidden'&&ocr.lines)flags.push('背景检出文字，检查是否出现招牌');
    if(ocr.rightMatches)flags.push('画面右侧疑似出现本店店名');
    manual.push('文字识别可能漏掉小字、竖排及变形字');
  }
  const faces=detection.faces?.length??null,hands=detection.hands??null;
  if(faces===null)manual.push('本机人脸检测不可用');
  else if(count>0&&faces!==count)flags.push('检出 '+faces+' 张脸，计划 '+count+' 人，请复核遮挡或多余人物');
  const expectedHands=actors.reduce((n,a)=>{
    const grip=String(a.end?.hand||'');
    return n+(/双手|左右手|右手.*左手|左手.*右手/.test(grip)?2:/左手|右手/.test(grip)?1:0);
  },0);
  if(expectedHands&&hands!==null&&hands<expectedHands)flags.push('可见手部少于调度预期，请核对手势及道具遮挡');
  if(actors.some(a=>/笔|书写|写字/.test(a.end?.prop+' '+a.action)))manual.push('核对执笔侧、笔尖落纸与另一只手');
  return {status:flags.length?'check':'review',...stats,faces,hands,ocr:ocr||null,flags,manual};
}
async function audit(buffer,style,count,previous,actors){
  try{
    const photo=require('electron').nativeImage.createFromBuffer(buffer);
    if(photo.isEmpty())throw Error('decode');
    const size=photo.getSize();
    const thumb=photo.resize({width:Math.max(1,Math.round(size.width*320/Math.max(size.width,size.height))),quality:'good'});
    const {width,height}=thumb.getSize();
    const detection=await vision(buffer,style.profile.shop);
    return rate(pixels(thumb.toBitmap(),width,height,detection.faces),detection,style,count,previous,actors);
  }catch{
    return {status:'unavailable',flags:['本机画面检测未完成'],manual:['手工核对布光、角色、动作和招牌']};
  }
}
let queue=Promise.resolve();
function review(buffer,style,count=0,previous,actors=[]){
  if(!style?.active)return Promise.resolve(null);
  const task=queue.then(()=>audit(buffer,style,count,previous,actors));
  queue=task.then(()=>{},()=>{});
  return task;
}
module.exports={review,pixels,rate};
