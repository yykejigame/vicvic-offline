'use strict';
const {check,sha}=require('./motion-plan');
const RATE=24000;
const text=(v,max=120)=>{
  check(typeof v==='string'&&v.trim()&&v.length<=max&&!/(?:[\x00-\x1f]|:\/\/|\/Users\/|\/private\/|\/media\/|data:audio)/i.test(v),'台词、音色或情绪须为不含路径的短句');
  return v.trim();
};
function wav(input,rate=RATE) {
  const b=Buffer.alloc(44+input.length*2);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(2*rate,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=0;i<input.length;i++)b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(input[i]*32767))),44+2*i);
  return b;
}
function parse(buf){
  check(Buffer.isBuffer(buf)&&buf.length<=4*1024*1024&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WAVE','请选择有效 WAV 音频');
  let samples,ok=false;
  for(let p=12;p+8<=buf.length;){
    const k=buf.toString('ascii',p,p+4),n=buf.readUInt32LE(p+4);p+=8;
    check(p+n<=buf.length,'WAV 文件不完整');
    if(k==='fmt '&&n>=16)ok=buf.readUInt16LE(p)===1&&buf.readUInt16LE(p+2)===1&&buf.readUInt32LE(p+4)===RATE&&buf.readUInt16LE(p+14)===16;
    if(k==='data'&&n%2===0)samples=buf.subarray(p,p+n);
    p+=n+(n%2);
  }
  check(ok&&samples?.length>=RATE*.1&&samples.length<=RATE*2*32,'请使用 0.05–32 秒的 24kHz 单声道 PCM16 WAV');
  return Float32Array.from({length:samples.length/2},(_,i)=>samples.readInt16LE(2*i)/32768);
}
function energy(data){
  const e=[];let peak=0;
  for(let i=0;i<data.length;i+=240){
    let s=0;const end=Math.min(i+240,data.length);
    for(let j=i;j<end;j++){s+=data[j]**2;peak=Math.max(peak,Math.abs(data[j]))}
    e.push(Math.sqrt(s/(end-i)));
  }
  const top=[...e].sort((a,b)=>b-a)[Math.floor(e.length*.08)];
  const gate=Math.max(.001,top*.066);
  const first=e.findIndex(x=>x>gate),last=e.findLastIndex(x=>x>gate);
  return {duration:Math.round(data.length/24),on:first*10,off:Math.min((last+1)*10,Math.round(data.length/24)),peak,gate,top,e};
}
function inspect(buf){
  const {duration,on,off,peak}=energy(parse(buf));
  check(on>=0&&off-on>=40&&peak>.002,'录音过轻或无有效声音');
  return {duration,on,off,hash:sha(buf)};
}
function voices(plan){
  return (plan?.actors||[]).map((a,i)=>({slug:a.slug,name:a.name,side:a.end?.side||a.start?.side||(['左','中','右'][i])}));
}
const modes=['silent','native','reference','local'];
function resolve(input,cast,seconds,bank,read){
  const mode=input?.mode||'silent';
  check(modes.includes(mode),'未知对白模式');
  if(mode==='silent'){check(!input?.lines?.length,'无声模式不能携带对白');return null}
  check(cast.length>0&&cast.length<=3&&new Set(cast.map(a=>a.slug)).size===cast.length,'请先为首镜绑定一至三位演员');
  check(new Set(cast.map(a=>a.side)).size===cast.length&&cast.every(a=>['左','中','右'].includes(a.side)),'人物方位待核对');
  check(Array.isArray(input.lines)&&input.lines.length>=1&&input.lines.length<=12,'请输入 1–12 句台词');
  const voicesByActor=new Map();
  let last=0;
  const lines=input.lines.map((l,i)=>{
    const who=cast.find(a=>a.slug===l.actor);
    check(who,'说话人不在本镜');
    const words=text(l.text,100),emotion=text(l.emotion||'自然',25);
    const take=l.take?bank.find(v=>v.id===l.take&&v.kind==='voice'&&v.actor===who.slug):null;
    check(take||(!l.take&&mode==='native'),'请为每句选择该角色的干声版本');
    if(take){
      check(take.text===words,'台词已修改，请重新录音或换回相同台词的版本');
      check(sha(read(take))===take.hash,'音频内容已变，请重新导入');
      check(!voicesByActor.has(who.slug)||voicesByActor.get(who.slug)===take.voice,'同一角色的音色设置不一致');
      voicesByActor.set(who.slug,take.voice);
    }
    if(take)check(!l.voice||l.voice===take.voice,'音色已修改，请重新选择干声');
    const length=take?.duration??Math.round(Number(l.durationMs)||Math.max(600,Array.from(words.replace(/[，。！？、…\s]/g,'')).length*235));
    const start=input.auto===true?last+(i?140:250):Number(l.startMs);
    check(Number.isInteger(start)&&Number.isInteger(length)&&start>=last&&start>=0&&length>=200,'台词时段重叠、过短或起点无效');
    const end=start+length;
    check(end<=Math.round(seconds*1000),'第 '+(i+1)+' 句超出片长，请缩短台词、调整时间或延长镜头');
    last=end;
    return {...who,text:words,emotion,start,end,on:start+(take?.on||0),off:start+(take?.off||length),voice:take?.voice||text(l.voice||'原生音色',50),take:take?.id||'',hash:take?.hash||'',version:take?.version||0};
  });
  check(Array.isArray(input.layers||[])&&(input.layers||[]).length<=10,'最多 10 条环境、拟音或配乐音轨');
  const layers=(input.layers||[]).map(x=>{
    const v=bank.find(t=>t.id===x.id&&['room','effect','music'].includes(t.kind));
    const start=Number(x.startMs??0),db=Number(x.db??0);
    check(v&&Number.isInteger(start)&&start>=0&&start<seconds*1000&&Number.isFinite(db)&&db>=-60&&db<=18,'环境分轨时间或增益不正确');
    check(sha(read(v))===v.hash,'环境素材已变化');
    return {id:v.id,kind:v.kind,start,db,hash:v.hash};
  });
  check(mode!=='local'||lines.length>0,'请先选择干声');
  const r={mode,cast,lines,layers,seconds};
  r.stamp=sha(r);
  return r;
}
function prompt(score){
  if(!score)return '无对白，无音乐。';
  const numbered=new Map(),role=a=>a.side+'侧的'+a.name;
  for(const line of score.lines)if(!numbered.has(line.slug))numbered.set(line.slug,numbered.size+1);
  return ['中文有声短剧，人声与口型同步，普通话自然对话。无配乐、无字幕。仅按下列时段、说话人和原句发音，不改词、不重复。',
    score.mode==='reference'?'图1为开始构图，图2如有则为结束构图；按编号绑定每位角色的音色。':'按角色保持各自音色不变。'+score.lines.map(l=>l.name+'：'+l.voice).join('；'),
    ...score.lines.map(l=>(l.on/1000)+'–'+(l.off/1000)+'秒，仅'+role(l)+(score.mode==='reference'?'（音色参考音频'+numbered.get(l.slug)+'）':'')+'以'+l.emotion+'的语气说：“'+l.text+'” ；其余人闭口倾听，以眨眼和表情回应。'),
    '每句发音时说话者嘴唇可见，按音节张合，停顿时自然闭口。道具和运镜不能遮挡正在说话的嘴。台词以外无其他人声。'
  ].join('\n');
}
function render(score,bank,read){
  const dry=new Float32Array(Math.round(score.seconds*RATE)),fx=new Float32Array(dry.length);
  const insert=(v,start,level,target)=>{
    const bytes=read(v);
    check(sha(bytes)===v.hash,'素材已变化');
    const a=parse(bytes),offset=start*24;
    for(let i=0;i<a.length&&offset+i<target.length;i++)target[offset+i]+=a[i]*level;
  };
  for(const l of score.lines){
    const v=bank.find(t=>t.id===l.take&&t.actor===l.slug&&t.hash===l.hash);check(v,'缺少台词的本机干声');
    insert(v,l.start,1,dry);
  }
  for(const l of score.layers)insert(bank.find(t=>t.id===l.id&&t.hash===l.hash),l.start,10**(l.db/20),fx);
  const mix=Float32Array.from(dry,(v,i)=>v+fx[i]);
  let peak=0;for(const v of mix)peak=Math.max(peak,Math.abs(v));
  if(peak>.95)for(let i=0;i<mix.length;i++)mix[i]*=.95/peak;
  return {dry:wav(dry),mix:wav(mix)};
}
module.exports={RATE,parse,wav,energy,inspect,voices,resolve,prompt,render,text};
