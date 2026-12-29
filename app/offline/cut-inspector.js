'use strict';
const path=require('node:path'),{execFile,spawn}=require('node:child_process');
const run=require('node:util').promisify(execFile);
const {check}=require('./motion-plan'),{ffmpeg}=require('./dialogue-review');
const round=n=>Math.round(n*100)/100;
const median=a=>a.length?[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]:0;
async function metadata(file){
  const exe=ffmpeg();check(exe,'请安装 FFmpeg 和 ffprobe');
  const {stdout}=await run(path.join(path.dirname(exe),'ffprobe'),
    ['-v','error','-show_entries','stream=codec_type,start_time,width,height,nb_frames,duration,avg_frame_rate','-of','json',file],{timeout:30000});
  const streams=JSON.parse(stdout).streams,v=streams.find(s=>s.codec_type==='video');
  check(v&&Number(v.duration)>0&&Number(v.duration)<601,'底片长度不支持');
  const [a,b]=v.avg_frame_rate.split('/').map(Number),fps=a/b;
  check(fps>0&&fps<=60,'底片帧率无效');
  const offset=Number(v.start_time)||0;
  return {fps,frames:Number(v.nb_frames),width:v.width,height:v.height,duration:Number(v.duration),offset,
    audio:streams.some(s=>s.codec_type==='audio')};
}
function distance(a,b){
  let sum=0,large=0,bias=0;
  for(let n=0;n<a.length;n++){
    const d=b[n]-a[n],x=Math.abs(d);sum+=x;bias+=d;
    if(x>18)large++;
  }
  return {mad:sum/a.length,area:large/a.length,bias:Math.abs(bias/a.length)};
}
// Read the decoded presentation order exactly once, never pad a frame at t=0.
// Only two reduced luma planes are retained between chunks.
// Peak tile change on each side below the eyes. Persists no pixels.
function localMotion(a,b,w){
  const h=a.length/w,lanes=[0,0];
  for(let y=Math.floor(h*.25);y<h;y+=h/8){
    for(let x=0;x<w;x+=w/6){
      let sum=0;
      for(let j=y;j<y+h/8;j++){
        const end=j*w+x+w/6;
        for(let i=j*w+x;i<end;i++)sum+=Math.abs(b[i]-a[i]);
      }
      const side=Number(x>=w/2);
      lanes[side]=Math.max(lanes[side],round(sum*48/a.length));
    }
  }
  return lanes;
}
async function deltas(file,meta,local=false){
  const n=meta.duration<=20?180:72,bytes=n*(n*16/9);
  const child=spawn(ffmpeg(),['-nostdin','-v','error','-copyts','-threads','2','-i',file,
    '-map','0:v:0','-an','-sn','-dn','-vf','scale='+n+':'+(n*16/9)+':flags=area,format=gray',
    '-fps_mode','passthrough','-f','rawvideo','pipe:1'],{stdio:['ignore','pipe','ignore']});
  const closed=new Promise(resolve=>{child.once('error',()=>resolve(-1));child.once('close',resolve)});
  const timer=setTimeout(()=>child.kill('SIGKILL'),180000);
  let previous=null,current=Buffer.alloc(bytes),older=null,fill=0;
  const diff=[];
  try{
    for await(const block of child.stdout){
      let start=0;
      while(start<block.length){
        const count=Math.min(bytes-fill,block.length-start);
        block.copy(current,fill,start,start+count);fill+=count;start+=count;
        if(fill!==bytes)continue;
        const d=previous?distance(previous,current):{mad:0,area:0,bias:0};
        if(local&&previous)d.lanes=localMotion(previous,current,n);
        if(older&&diff.at(-1).mad>=16&&d.mad>=16&&distance(older,current).mad<8){diff.at(-1).flash=true;d.flash=true}
        diff.push(d);
        check(diff.length<=36100,'视频样本过长');
        const keep=older||Buffer.alloc(bytes);older=previous;previous=current;current=keep;fill=0;
      }
    }
    check(await closed===0&&!fill&&diff.length>1&&(!meta.frames||diff.length===meta.frames),'视频逐帧解码不完整');
    return diff;
  }finally{clearTimeout(timer);if(child.exitCode==null)child.kill()}
}
function classify(ds,meta,marks){
  const {fps,offset=0}=meta;
  check(marks.every((n,i)=>Number.isInteger(n)&&n>0&&n<ds.length&&(!i||n>marks[i-1])),'计划切点无效');
  const edges=[],flashes=[];
  for(let i=1;i<ds.length;i++){
    const d=ds[i];
    if(d.flash){flashes.push(i);continue}
    if(d.mad<17||d.area<.23)continue;
    const med=median(ds.slice(Math.max(0,i-7),i+8).map(x=>x.mad));
    if(d.mad<Math.max(17,med*3.5)||d.bias>d.mad*.94&&d.mad<40)continue;
    if(ds[i-1].mad>d.mad||ds[i+1]?.mad>d.mad)continue;
    const planned=marks.find(n=>Math.abs(n-i)<=1);
    const time=offset+i/fps;
    edges.push({frame:i,pts:Math.round(time*1000)/1000,mad:round(d.mad),area:round(d.area*100),
       shot:marks.filter(n=>n<=i).length+1,planned:planned??null});
  }
  return {frames:ds.length,fps,offset,edges,flashes,marks,extra:edges.filter(e=>!e.planned).map(e=>e.frame),
    missing:marks.filter(t=>!edges.some(e=>e.planned===t))};
}
async function scan(file,marks){
  const meta=await metadata(file);
  const ds=await deltas(file,meta);
  return {...classify(ds,meta,marks),width:meta.width,height:meta.height,audio:meta.audio};
}
async function hands(file,binary,settle=false){
  const tool=binary||(process.resourcesPath&&path.resolve(process.resourcesPath,'..','Helpers','VicVicMotionProbe'));
  if(!tool)return [];
  try{
    const {stdout}=await run(tool,[file,settle?'--settle':'--handoff'],{timeout:120000,maxBuffer:500000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}});
    const list=JSON.parse(stdout);
    return Array.isArray(list)&&list.every(t=>Number.isInteger(t.frame))?list:[];
  }catch{return []}
}
module.exports={scan,metadata,distance,deltas,classify,hands,median};
