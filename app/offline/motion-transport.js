'use strict';
// Wan 3 media dialect. Do not fall back to a text-only render or a different service.
// https://370.ai/docs/api/submit-wan3-video-task
const {check,sha}=require('./motion-plan');
const supported=/^wan3\.0-video(?:-prime)?$/;
function capability(profile){
  const p=profile||{},model=String(p.model||'');
  let url;
  try{url=new URL(p.baseUrl)}catch{return {ok:false,reason:'未设置视频服务'}}
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  const known=url.origin==='https://api.router.ai';
  const dialect=known||p.motionAdapter==='wan3';
  const pairs=p.supportsLastFrame!==false&&p.supportsFirstLastFrame!==false&&
    (known||p.supportsLastFrame===true||p.supportsFirstLastFrame===true);
  const template=p.submitBody;
  let reason='';
  if(!supported.test(model)||!dialect||(!local&&url.protocol!=='https:')||url.username||url.password||url.search||url.hash)
    reason='请选择已验证的 Wan 3 视频配置';
  else if(p.bodyTemplate||p.submitPath!=='/v1/videos/generations'||p.pollPath!=='/v1/videos/generations/{id}'||
     String(p.submitMethod||'POST').toUpperCase()!=='POST'||String(p.pollMethod||'GET').toUpperCase()!=='GET'||
     !Array.isArray(template?.input?.media)||!template.input.media.some(m=>m.type==='first_frame')||
     Object.keys(p.extraBody||{}).length||p.apiKeyQueryParam)
    reason='模板不兼容单次动态任务，请核对服务路径、额外参数和媒体字段';
  else if(!local&&!p.apiKey&&!p.headers?.Authorization&&!p.headers?.authorization)reason='请先配置视频模型凭据';
  else if(p.supportsImageToVideo===false||p.supportsDataUrl===false||p.supportsBase64===false||
          (!known&&p.supportsDataUrl!==true&&p.supportsBase64!==true))
    reason='服务未确认支持内联图片，已阻止无参考生成';
  const durations=[4,5,6,8,10,12].filter(n=>n>=Number(p.minDurationSec||2)&&n<=Number(p.maxDurationSec||p.maxDuration||p.duration||30)&&
    (!p.supportedDurations?.length||p.supportedDurations.map(Number).includes(n)));
  const resolutions=['480P','720P','1080P'].filter(n=>!p.supportedResolutions?.length||p.supportedResolutions.map(s=>String(s).toUpperCase()).includes(n));
  if(!durations.length||!resolutions.length)reason='无适用时长或分辨率';
  const sound=(known||p.supportsDialogue===true)&&p.supportsDialogue!==false;
  const voices=!!(sound&&p.dialogueAudioRefs&&Object.keys(p.dialogueAudioRefs).length);
  return {ok:!reason,reason,pairs,sound,voices,model:supported.test(model)?model:'',durations,resolutions};
}
// Only pre-authorised, time-limited assets on the configured profile. Never expose the
// signed link to the UI or silently publish private dry takes to an upload service.
function speechMedia(profile,score){
  if(!score)return [];
  const cap=capability(profile);
  check(cap.sound&&['native','reference'].includes(score.mode),'模型未确认支持同步对白');
  if(score.mode==='native')return [];
  check(cap.voices,'尚未配置受信任的临时音频地址。可选本机干声预演，或原生有声（不锁定音色）');
  const used=new Set(),media=[];let total=0;
  for(const l of score.lines){
    if(used.has(l.slug))continue;
    used.add(l.slug);
    const entry=Object.hasOwn(profile.dialogueAudioRefs,l.hash)?profile.dialogueAudioRefs[l.hash]:null;
    check(entry&&Number(entry.expiresAt)>Date.now()+60000,'角色干声的临时地址缺失或即将过期');
    let url;try{url=new URL(entry.url)}catch{throw Error('音频参考链接无效')}
    check(url.protocol==='https:'&&!url.username&&!url.password&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)&&
      !/\.(?:internal|local|localhost)$/i.test(url.hostname),'只支持受信任的临时 HTTPS 音频链接');
    check(l.end-l.start>=1000,'参考音色的首条干声需至少一秒');
    total+=l.end-l.start;
    media.push({type:'reference_audio',url:url.href});
  }
  check(media.length>0&&media.length<=5&&total<=15000,'请控制音频参考总长度在 15 秒以内');
  return media;
}
function build(profile,plan,refs){
  const cap=capability(profile);
  check(cap.ok,cap.reason);
  check(refs.length===(plan.mode==='pair'?2:1)&&(!plan.mode||['first','pair'].includes(plan.mode)),'首尾帧数量错误');
  const voiced=!!plan.speech,usesAudio=plan.speech?.mode==='reference';
  check(!usesAudio||plan.mode==='first','首尾帧与参考音频不可混传');
  check(cap.pairs||refs.length===1,'仅支持首帧，请重新预览');
  check(cap.resolutions.includes(plan.resolution)&&cap.durations.includes(plan.seconds),'时长或分辨率已变化');
  const media=refs.map(({buffer,mime},i)=>{
    check(/^image\/(?:jpeg|png|webp)$/.test(mime)&&Buffer.isBuffer(buffer)&&buffer.length>0&&buffer.length<=20*1024*1024,'本机参考图不可用');
    check(sha(buffer)===plan.refs[i].hash,'参考图已变化');
    return {type:usesAudio?'reference_image':i?'last_frame':'first_frame',url:'data:'+mime+';base64,'+buffer.toString('base64')};
  });
  media.push(...speechMedia(profile,plan.speech));
  return {model:cap.model,input:{prompt:plan.prompt,media},parameters:{resolution:plan.resolution,ratio:'adaptive',
    duration:plan.seconds,prompt_extend:false,audio:voiced,watermark:profile.submitBody?.parameters?.watermark??false}};
}
function headers(profile){
  const h=new Headers(profile.headers||{});
  if(!h.has('authorization')&&profile.apiKey)h.set('Authorization','Bearer '+String(profile.apiKey).trim());
  h.set('Content-Type','application/json');
  return h;
}
function fault(note,kind='hold'){return Object.assign(Error(note),{userMessage:note,kind})}
const endpoint=p=>String(p.baseUrl).replace(/\/+$/,'');
async function request(profile,body,id){
  const submit=body!==null;
  const url=endpoint(profile)+(submit?profile.submitPath:profile.pollPath.replace('{id}',encodeURIComponent(id)));
  const resp=await fetch(url,{method:submit?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(submit?125000:30000),
    headers:headers(profile),...(submit?{body:JSON.stringify(body)}:{})});
  if(!resp.ok){
    throw fault((submit?'视频提交':'查询原任务')+' HTTP '+resp.status+'。未自动重试。',
      submit&&resp.status>=400&&resp.status<500&&![408,409].includes(resp.status)?'failed':'hold');
  }
  const j=await resp.json();
  const ref=j.id||j.task_id||j.data?.id||j.output?.task_id;
  const status=String(j.status||j.output?.task_status||j.data?.status||'').toLowerCase();
  const remote=j.output?.video_url||j.content?.video_url||j.data?.video_url||j.video_url||j.url||j.data?.url;
  if(['failed','failure','canceled','cancelled','rejected','timeout','error'].includes(status))throw fault('服务方报告任务失败。没有再次提交。','failed');
  if(!submit&&j.id!=null&&String(j.id)!==String(id))throw fault('任务编号不一致，已停止查询');
  const task=submit&&ref!=null?String(ref):id;
  if(task&&!/^[a-zA-Z0-9_.:-]{1,240}$/.test(task))throw fault('服务返回的任务标识不可用');
  const done=['succeeded','success','complete','completed','done','finished'].includes(status);
  if(done&&!remote)throw fault('服务尚未提供可用视频，请稍后查询原任务');
  if(!task&&!remote)throw fault('服务未返回可核实的受理编号，请核对服务端记录，勿重交');
  return {id:task,remote:done||!status?remote:null};
}
async function download(p,src,isPublic,hops=0){
  const u=new URL(src),same=u.origin===new URL(p.baseUrl).origin;
  if(u.username||u.password||!same&&!(u.protocol==='https:'&&isPublic(u.href)))throw fault('视频下载地址不可用');
  const r=await fetch(u.href,{method:'GET',headers:same&&hops===0?headers(p):{},redirect:'manual',signal:AbortSignal.timeout(120000)});
  if([301,302,303,307,308].includes(r.status)){
    const dest=r.headers.get('location');
    if(!dest||hops>=2)throw fault('下载跳转异常，请查询原任务');
    await r.body?.cancel();
    return download(p,new URL(dest,u).href,isPublic,hops+1);
  }
  if(!r.ok||!r.body)throw fault('视频下载 HTTP '+r.status+'，可查询原任务');
  const chunks=[];let n=0;
  for await(const bytes of r.body){
    n+=bytes.length;if(n>160*1024*1024)throw fault('候选超过 160 MB，未导入');
    chunks.push(bytes);
  }
  const buffer=Buffer.concat(chunks,n);
  if(n<512||buffer.toString('ascii',4,8)!=='ftyp')throw fault('未收到可识别的 MP4，未计作完成');
  return buffer;
}
async function run({profile,plan,refs,existing,onReceipt,onStage,isPublic}){
  let id=existing;
  // Exactly one POST in the new-job branch. Recovery is GET-only.
  let state=existing?{id:existing}:await request(profile,build(profile,plan,refs));
  if(!existing&&state.id){id=state.id;onReceipt(id)}
  const start=Date.now();
  const max=Math.min(1200000,Math.max(30000,Number(profile.maxWaitMs)||600000));
  const interval=Math.min(30000,Math.max(2000,Number(profile.pollIntervalMs)||3500));
  while(!state.remote){
    if(!id||Date.now()-start>max)throw fault('等待超时，可继续查询原任务，不要重复提交');
    if(!existing)await new Promise(resolve=>setTimeout(resolve,interval));
    existing=null;
    state=await request(profile,null,id);
  }
  onStage('downloading');
  return download(profile,state.remote,isPublic);
}
module.exports={capability,build,run,speechMedia};
