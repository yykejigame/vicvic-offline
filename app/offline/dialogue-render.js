'use strict';
// Optional preview for an existing take. Bounded local lip deformation only;
// not a neural re-dub and not a substitute for checking expressions.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {check}=require('./motion-plan');
const Review=require('./dialogue-review'),Score=require('./dialogue-score');
function smooth(v){const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t)}
function envelope(data,score){
  const e=Score.energy(data).e,track=new Map();
  for(const l of score.lines){
    const a=Math.floor(l.on/10),b=Math.ceil(l.off/10);
    const samples=e.slice(a,b),level=[...samples].sort((x,y)=>y-x)[Math.floor(samples.length*.12)]||.01;
    const amps=track.get(l.slug)||new Float32Array(e.length);
    for(let i=a;i<b;i++){
      const x=samples[i-a]/level;
      const value=Math.min(1,Math.max(0,(Math.sqrt(x)-.14)*1.04));
      amps[i]=value;
    }
    track.set(l.slug,amps);
  }
  return (slug,ms)=>{
    const arr=track.get(slug);if(!arr)return 0;
    const center=Math.round((ms+28)/10);
    let n=0;
    for(let k=-4;k<=4;k++)n+=(arr[center+k]||0)*(5-Math.abs(k));
    return n/25;
  };
}
function pose(probe,cast,ms){
  const rows=probe.samples,i=rows.findIndex(x=>x.ms>=ms);
  const right=rows[i<0?rows.length-1:i],left=rows[i<0?rows.length-1:Math.max(0,i-1)];
  const a=Review.ordered(left,cast),b=Review.ordered(right,cast);
  if(!a.length||a.length!==b.length||right.ms-left.ms>140)return [];
  const t=(ms-left.ms)/Math.max(1,right.ms-left.ms);
  return a.map((l,j)=>{
    const r=b[j],p={slug:l.slug};
    if(Math.hypot(r.x-l.x,r.y-l.y)>.055||Math.abs(r.rotation-l.rotation)>.24||Math.abs(l.width/r.width-1)>.32)
      return t<.5?l:r;
    for(const k of ['x','y','width','rotation','gap'])p[k]=l[k]+(r[k]-l[k])*t;
    return p;
  });
}
function articulate(rgb,w,h,m,v,active){
  const x=m.x*w,y=m.y*h,span=m.width*w,c=Math.cos(m.rotation),s=Math.sin(m.rotation);
  if(span<15||span>Math.min(w,h)*.34||x<span*.75||x+span*.75>w||y<span*.5||y+span*.5>h)return false;
  const from=Math.min(.25,Math.max(.01,m.gap-.026));
  const target=active ? .008+(span<38 ? .216:.171)*v : .012;
  const delta=Math.max(-.085,Math.min(span<38 ? .165 : .134,target-from));
  if(Math.abs(delta)<.008)return false;
  const x0=Math.max(0,Math.floor(x-span*.75)),x1=Math.min(w-1,Math.ceil(x+span*.75));
  const y0=Math.max(0,Math.floor(y-span*.67)),y1=Math.min(h-1,Math.ceil(y+span*.67));
  const src=Buffer.from(rgb.subarray(y0*w*3,(y1+1)*w*3));
  const sample=(px,py,k)=>{
    px=Math.min(w-2,Math.max(0,px));py=Math.min(y1-1,Math.max(y0,py));
    const ax=Math.floor(px),ay=Math.floor(py),rx=px-ax,ry=py-ay,base=((ay-y0)*w+ax)*3+k;
    return (1-ry)*((1-rx)*src[base]+rx*src[base+3])+ry*((1-rx)*src[base+w*3]+rx*src[base+w*3+3]);
  };
  for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
    const u=((i-x)*c+(j-y)*s)/span,d=(-(i-x)*s+(j-y)*c)/span;
    const corner=1-smooth((Math.abs(u)-.12)/.37),fade=1-smooth((Math.abs(d)-.115)/.29);
    if(!corner||!fade)continue;
    const separation=delta*corner,oldGap=from*corner,newGap=Math.max(.004,oldGap+separation);
    const z=d+.10*u*u;
    const amount=Math.max(-.5,Math.min(.5,(z-.18*separation)/newGap));
    const move=(.18+amount)*separation*span*fade;
    const rim=smooth((newGap*.5-Math.abs(z-.18*separation))*span*.88);
    const shade=delta>0?Math.min(.62,.78*rim*corner*smooth(delta/.09)):0;
    for(let k=0;k<3;k++){
      const color=sample(i+s*move,j-c*move,k);
      rgb[(j*w+i)*3+k]=Math.round(color*(1-shade)+[65,27,30][k]*shade);
    }
  }
  return true;
}
async function render(file,score,tracks,tool){
  const exe=Review.ffmpeg();check(exe,'本机合片需要 FFmpeg');
  const probe=await Review.measure(file,tool);
  const {width:w,height:h,fps,duration}=probe;
  check(w*h<=2304000&&fps<=60&&duration<=15&&Math.abs(duration-score.seconds)<.14,'视频规格或长度与对白计划不符');
  check(score.lines.at(-1).off<=duration*1000,'片尾会截断最后一句，请调整时长');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vicvic-speech-')),out=path.join(tmp,'preview.mp4'),mix=path.join(tmp,'mix.wav');
  const bytes=w*h*3,level=envelope(Score.parse(tracks.dry),score);
  let reader,writer;
  const start=args=>spawn(exe,['-nostdin','-n','-threads','2','-v','error',...args],{stdio:['pipe','pipe','ignore']});
  try{
    fs.writeFileSync(mix,tracks.mix,{mode:0o600});
    reader=start(['-i',file,'-map','0:v:0','-an','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    writer=start(['-f','rawvideo','-s',w+'x'+h,'-pix_fmt','rgb24','-r',String(fps),'-i','pipe:0','-i',mix,
      '-map','0:v:0','-map','1:a:0','-c:v','libx264','-threads','2','-preset','veryfast','-crf','15','-pix_fmt','yuv420p',
      '-c:a','aac','-b:a','160k','-ar','48000','-af','apad','-t',String(duration),'-movflags','+faststart',out]);
    const done=p=>new Promise(resolve=>{p.on('error',()=>resolve(1));p.on('close',code=>resolve(code??1))});
    const finished=Promise.all([done(reader),done(writer)]);
    let broken=false;
    writer.stdin.on('error',()=>{broken=true});
    const frame=Buffer.alloc(bytes);
    let count=0,tracked=0,moved=0,pos=0;
    for await(const buf of reader.stdout){
      let offset=0;
      while(offset<buf.length){
        const n=Math.min(bytes-pos,buf.length-offset);buf.copy(frame,pos,offset,offset+n);pos+=n;offset+=n;
        if(pos!==bytes)continue;
        const t=count*1000/fps,faces=pose(probe,score.cast,t);
        if(faces.length)tracked++;
        const cue=score.lines.find(l=>t>=l.on-25&&t<l.off+25);
        if(cue)for(const face of faces){
          const active=face.slug===cue.slug;
          const changed=articulate(frame,w,h,face,level(face.slug,t),active);
          if(active&&changed)moved++;
        }
        check(!broken,'本机编码中断');
        if(!writer.stdin.write(Buffer.from(frame)))await once(writer.stdin,'drain');
        pos=0;count++;
      }
    }
    writer.stdin.end();
    const codes=await finished;
    check(codes.every(n=>n===0)&&count===probe.frames&&!pos,'未完成整段合片');
    check(moved&&tracked>=count*.55,'口部可见性不足，未输出冒充对口型的混音片');
    return {buffer:fs.readFileSync(out),stats:{count,tracked,moved}};
  }finally{
    if(reader?.exitCode===null)reader.kill();
    if(writer?.exitCode===null)writer.kill();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
module.exports={render,articulate,envelope,pose};
