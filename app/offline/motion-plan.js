'use strict';
const {createHash}=require('node:crypto');
const sha=x=>createHash('sha256').update(Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
const check=(ok,s)=>{if(!ok)throw Error(s)};
const field=(x,n=250)=>{
  const s=String(x??'').trim();
  check(s.length<=n&&!/(?:[a-z]+:\/\/|\/Users\/|\/private\/|\/media\/|data:image|[\x00-\x1f])/i.test(s),'动作描述请使用短句，不要填入地址或本机路径');
  return s;
};
const camera={
 detail:'固定近景，突出手与道具的接触；保持动作方向，不重新从全身远景开始，不突然拉远',
 dialogue:'固定眼平，保持首图人物景别、明暗和视线轴。嘴部清晰可见，不以推拉、切镜或大幅移动代替表演',
 observe:'固定中全景，人物持续运动，机位不要替代表演',
 follow:'同轴缓推，跟随手部下移，短暂停留，再平顺拉开回双人全景；始终保持银幕左右关系',
 track:'摄影机在同一侧轻微横移跟随身体重心，前景有自然视差，不绕到背面'
};
const mood={
 natural:'内敛自然，有眼神交流、呼吸、微表情和重心变化',
 light:'轻松、温暖，眼神柔和、短暂微笑，手势自然利落',
 tense:'克制紧张，停顿时仍有呼吸和细微的视线移动'
};
const person=(actor,i)=>field(actor?.name||'角色'+(i+1),60);
function actorPlan(start,end) {
  const left=start?.actors||[],right=end?.actors||[];
  const warnings=[],people=[];
  for(const [i,a] of left.entries()){
    const b=right.find(b=>b.slug===a.slug);
    if(end&&!b)warnings.push(person(a,i)+' 在尾镜未绑定，检查是否离场');
    if(b){
      if(a.anchor!==b.anchor)warnings.push(person(a,i)+' 身份锚点有变化');
      if(a.outfit!==b.outfit)warnings.push(person(a,i)+' 服装版本有变化');
      if(a.end?.side!==b.end?.side)warnings.push(person(a,i)+' 站位换侧，核对轴线');
    }
    const from=a.end||a.start||{},to=b?.end||{};
    people.push({name:person(a,i),side:field(from.side,12),from:field([from.pose,from.prop].filter(Boolean).join('，')),
      to:field([to.pose,to.prop].filter(Boolean).join('，')),action:field(b?.action,400)});
  }
  if(right.some(b=>!left.some(a=>a.slug===b.slug)))warnings.push('尾镜有新人物，请明确从何处入画');
  if(start?.art?.active&&end?.art?.active&&start.art.profile.preset!==end.art.profile.preset)warnings.push('起止画面采用不同美术方案');
  if(!left.length||!right.length&&end)warnings.push('部分分镜没有角色调度，请手工核对身份和原图');
  return {people,warnings};
}
function defaults(people,seconds,hasTarget) {
  const states=people.map(a=>a.side+'侧'+a.name+'：'+a.from).join('；');
  const target=people.filter(a=>a.to).map(a=>a.name+'：'+a.to).join('；');
  const writing=people.find(a=>/碗|杯/.test(a.from)&&/笔|写字|记账/.test(a.to+a.action));
  const cleaning=people.find(a=>/拖把|拖地/.test(a.to+a.action));
  const prop=writing?.from.includes('杯')?'杯':'碗';
  const actions=[
    states?states+'。短暂对视，眨眼、呼吸，身体略前倾':'依首图开始，目光先行，动作自然启动',
    writing?writing.name+' 双手沿短弧将'+prop+'轻放桌面，触桌后才松手，视线移向纸页':'主角先转移目光和重心，再伸手或迈步，保持手与物体真实接触',
    writing?'机位短暂靠近桌面，右手拇指和食指捏起黑笔，左手按住账页，笔尖接触纸面并移动':'跟随主要动作经过中间姿势，关节自然运动，手指与道具保持接触',
    cleaning?cleaning.name+' 向前移重心、双脚着地站起，伸手接住身侧的拖把，弯腰向前拖动':'另一侧动作自然承接，人在画面内走位，保持环境和服装连续',
    hasTarget&&target?target+'。沿动作方向收至尾图，保留微小动作':'在动作完成处自然收势，保留呼吸和环境动态'
  ];
  const cuts=[0,.2,.425,.625,.81,1].map(p=>Math.round(seconds*p*10)/10);
  return actions.map((action,i)=>({start:cuts[i],end:cuts[i+1],action:action.slice(0,380)}));
}
function beats(input,seconds){
  check(Array.isArray(input)&&input.length>=2&&input.length<=8,'请配置 2–8 个连续动作段');
  let last=0;
  const rows=input.map(v=>{
    const start=Number(v.start),end=Number(v.end),action=field(v.action,400);
    check(Number.isFinite(start)&&Number.isFinite(end)&&action&&start===last&&end>start&&end<=seconds&&
      Number.isInteger(start*10)&&Number.isInteger(end*10),'时间线须从 0 开始、前后相接、精确到 0.1 秒且动作非空');
    last=end;return {start,end,action};
  });
  check(last===seconds,'最后一个动作必须到达片尾');return rows;
}
function compose(start,end,d,cap,speech=null) {
  const seconds=Number(d.seconds??8),resolution=d.resolution||'720P';
  check(cap.durations.includes(seconds)&&cap.resolutions.includes(resolution),'当前模型未确认支持该时长或分辨率');
  const lens=d.camera||'follow',acting=d.acting||'natural';
  check(Object.hasOwn(camera,lens)&&Object.hasOwn(mood,acting),'无效的机位或表演模式');
  const {people,warnings}=actorPlan(start.plan,end?.plan);
  const action=beats(d.beats??defaults(people,seconds,!!end),seconds);
  const ambient=field(d.ambient??'保持原有光线、布景和天气，头发、袖口与背景随动作自然变化');
  const bridge=field(d.bridge??'手部接触和重心转移必须可见，道具在同一位置连续存在');
  const prompt=[
    seconds+'秒真人写实短剧。一镜到底，真实连续的肢体运动，不做幻灯片、叠化、画面变形或仅缩放静态照片。',
    end&&d.mode==='pair'?'第一帧为起始状态，最后一帧为动作完成时的构图，两者之间演完整段动作，禁止突然跳接。':'从首帧开始按时间表演，人物在镜内持续运动。',
    '表演：'+mood[acting]+'。摄影：'+camera[lens]+'。',
    ...action.map(x=>'('+x.start+'s–'+x.end+'s) '+x.action),
    '过渡：'+bridge+'。环境：'+ambient+'。',
    '保持相同五官、发型、年龄、服饰、身材、屏幕方位及道具数量。不要增加人、手臂、文字、招牌或霓虹。无字幕。',require('./dialogue-score').prompt(speech)
  ].join('\n');
  return {seconds,resolution,camera:lens,acting,beats:action,ambient,bridge,people:people.map(({action,...a})=>a),warnings,prompt};
}
module.exports={compose,defaults,camera,mood,check,sha};
