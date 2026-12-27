'use strict';
// Art intent is project data, not global model preferences. Original is opt-in passthrough
// for pre-11 projects; neither preview nor resolving a shot edits its source prompt.
const {createHash}=require('node:crypto');
const signature=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const must=(ok,message)=>{if(!ok)throw Error(message)};
const presets={
  original:{label:'沿用原画风',temperature:5000,exposure:0,palette:'',saturation:'normal',banNeon:false,signMode:'free',light:''},
  warm:{label:'明亮治愈',temperature:4900,exposure:0.8,palette:'蜂蜜木色、米白、浅青灰',saturation:'normal',banNeon:true,signMode:'unique',light:'通透明快的生活轻喜剧。高调柔光，前侧大面积柔光漫反射填亮两颊和眼窝，手部和深色衣物有层次，白衣纸张保留纹理'},
  natural:{label:'日光写实',temperature:5500,exposure:0.3,palette:'亚麻白、茶褐、浅橄榄绿',saturation:'normal',banNeon:false,signMode:'free',light:'自然生活质感，侧窗漫射，主光与柔和反光板补光平衡，色彩干净'},
  suspense:{label:'克制悬疑',temperature:4350,exposure:0,palette:'木棕、烟灰、月白',saturation:'muted',banNeon:true,signMode:'unique',light:'背景局部收光，人物暗侧用柔和轮廓光分离，避免死黑和强烈偏色'}
};
const moods={auto:'按剧情',calm:'日常',joy:'轻喜',tender:'温情',tension:'悬疑'};
const times={source:'沿用剧情时段',overcast:'阴天自然漫射光',dusk:'傍晚天光尚亮，室内暖白补光',night:'保留夜色，室内充分补光'};
const saturation={normal:'自然饱和',muted:'柔和低饱和',fresh:'清透鲜明'};
const signs={free:'按原设定',unique:'本店至多一块木匾',hidden:'画面内不出现招牌'};
function text(x,n){
  if(x==null)return '';
  must(typeof x==='string'&&x.length<=n&&!/(?:file:|[a-z]+:\/\/|\/Users\/|\/private\/|\/media\/|[\0-\x1f])/i.test(x),'美术说明请使用短句，不含网址或路径');
  return x.trim();
}
function valid(key,options){
  must(typeof key==='string'&&Object.hasOwn(options,key),'美术选项已过期');
  return key;
}
function numeric(x,min,max){
  must((typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(+x)&&+x>=min&&+x<=max,'请检查曝光或色温范围');
  return +x;
}
function normalize(input={}){
  must(input&&typeof input==='object'&&!Array.isArray(input),'美术设置无效');
  const preset=valid(input.preset??'original',presets),defaults=presets[preset];
  const v={...defaults,...input};
  must(typeof v.banNeon==='boolean','请选择灯具规范');
  const profile={preset,exposure:Math.round(numeric(v.exposure,-1.5,2)*10)/10,
    temperature:Math.round(numeric(v.temperature,3000,7000)),saturation:valid(v.saturation,saturation),
    palette:text(v.palette,80),banNeon:v.banNeon,signMode:valid(v.signMode,signs),
    decor:text(v.decor,180),shop:text(v.shop,28)};
  must(!profile.banNeon||!/(?:霓虹|灯箱|neon|LED)/i.test(profile.decor.replace(/(?:无|禁止|不要|不用|去掉|避免)(?:彩色)?(?:霓虹灯?|灯箱|LED)/gi,'')),'场景规范与禁用霓虹冲突，请改用木材、灰瓦或自然光描述');
  return profile;
}
function state(p){
  const a=p.artDirection;
  return {rev:a?.rev||0,profile:normalize(a?.profile),previous:a?.history?.at(-1)?.profile||null};
}
function catalog(p){
  const choices=Object.fromEntries(Object.entries(presets).map(([k,v])=>[k,{label:v.label,profile:normalize({preset:k})}]));
  return {...state(p),choices,moods,times,saturation,signs};
}
function save(p,b){
  const current=state(p);
  must(b.confirm===true&&b.artRev===current.rev,'全剧美术已变化，请刷新后确认');
  must(b.restore===true||typeof b.profile?.preset==='string','请选择全剧美术方案');
  if(b.restore)must(current.previous,'没有可恢复的美术版本');
  const profile=normalize(b.restore?current.previous:b.profile);
  // A store name is not a series-wide location. Only shot settings may inject it.
  profile.shop='';
  if(signature(current.profile)===signature(profile))return false;
  const history=[...(p.artDirection?.history||[]),{profile:current.profile,rev:current.rev}].slice(-12);
  p.artDirection={profile,rev:current.rev+1,history};
  return true;
}
function inferMood(s){
  const cue=[s.emotion,s.mood,s.title,s.imagePrompt].join(' ');
  if(/悬疑|紧张|危机|对峙|威胁|追捕/.test(cue))return 'tension';
  if(/轻喜|大笑|逗趣|调侃|玩笑/.test(cue))return 'joy';
  if(/安慰|温馨|温情|重逢|治愈/.test(cue))return 'tender';
  return 'calm';
}
function resolve(p,s,art={}){
  must(art&&typeof art==='object','镜头美术无效');
  const global=state(p);
  const local=art.scope==='shot';
  must(local||art.scope==null||art.scope==='project','请确认美术范围');
  must(!local||typeof art.profile?.preset==='string','请选择本镜美术方案');
  const profile=local?normalize(art.profile):global.profile;
  const {preset,temperature,exposure,palette,decor,banNeon,signMode,shop}=profile;
  const selected=valid(art.mood??'auto',moods);
  const mood=selected==='auto'?inferMood(s):selected;
  const time=valid(art.time??'source',times);
  const stageOnly=art.stageOnly===true;
  const active=preset!=='original';
  must(!stageOnly||active,'使用调度替代旧画面描述时，请先选择美术方案');
  const rev=local?null:global.rev;
  const stamp=signature({rev,profile,mood,time,stageOnly});
  if(!active)return {active,rev,stamp,profile,stageOnly:false};
  const moodLight={
    tension:'只压低背景亮度，面部、眼睛和道具仍清楚',
    joy:'面部光线开阔，眼神明亮，轻快通透',
    tender:'米白色漫反射，肤色温润，柔和过渡',
    calm:'自然平衡，柔和的阴影，动作细节清楚'
  }[mood];
  const label=presets[preset].label;
  const ev=Math.max(-1.5,Math.min(2,Math.round(10*(exposure+({joy:0.2,tension:-0.3}[mood]||0)))/10));
  const range=[Math.round((preset==='warm'?104:preset==='suspense'?65:90)+ev*11),Math.round(177+ev*9)];
  const light=presets[preset].light+'。'+moodLight+'。自然肤色，视觉焦点在人物眼神、手和道具。';
  const rules=[banNeon?'照明仅用自然散射光和柔和暖白常亮灯，窗外与地面无彩色发光广告和炫彩反射':'',
    signMode!=='free'?'对街、窗外、反射面只见朴素无字建筑，保持同场空间关系':'',
    signMode==='hidden'?'门楣在镜头以外，店铺内外均无可见文字招牌或标识':'',
    signMode==='unique'?'本店如有招牌只准一块不发光的深色木刻匾'+(shop?'，仅限「'+shop+'」':'')+'，不重复店名':''
  ].filter(Boolean);
  const brief=[label+' · '+moods[mood],times[time],light,'参考曝光 '+(ev>0?'+':'')+ev+' EV，参考白平衡 '+temperature+' K，'+saturation[profile.saturation],palette?'主色：'+palette:'',decor,...rules].filter(Boolean).join('。');
  return {active,rev,stamp,profile,label,time,mood,moodLabel:moods[mood],ev,range,stageOnly,brief,rules};
}
// Replace visual modifiers only in the outgoing copy. Keep plot, wardrobe, names, and action.
function direct(style,original,parts=[],master=false){
  if(!style.active)return {source:original,parts,notes:[]};
  const notes=new Set(),f=style.profile;
  function scrub(x){
    let t=String(x||'');
    function swap(rx,to,note){
      t=t.replace(rx,()=>{notes.add(note);return to});
    }
    if(f.banNeon)swap(/(?:彩色|闪烁的|发光的)?(?:霓虹灯?|LED(?:灯箱|屏)?|广告灯箱|neon(?:\s+lights?)?)(?:招牌|广告牌|灯带)?/gi,'素色木墙','移除发光广告');
    if(f.signMode!=='free'){
      if(f.shop&&t.includes(f.shop)){t=t.split(f.shop).join('本店');notes.add('已隔离店名，仅按招牌规则处理')}
      swap(/(?:对面|街对面|对街|窗外)[^。，；,\n]{0,12}(?:同名招牌|招牌|匾额|门牌|标牌)/g,'对街无字素墙','消除对街招牌');
      if(f.signMode==='hidden')swap(/(?:发光|木质|金色)?(?:招牌|牌匾|匾额|广告牌|signboard)/gi,'素墙','门匾不入镜');
    }
    if(f.preset==='warm'||style.ev>=0.4)swap(/(?:极度|非常)?(?:阴暗|昏暗|幽暗|低调光|黑压压|暗黑|阴森|光线微弱|仅靠油灯|low[- ]key lighting|dimly lit|underexposed)/gi,'柔光通透','替换压暗光线的旧提示');
    if(style.time!=='source'){
      swap(/雨夜/g,'下雨的'+strTime(style.time),'统一时段');
      swap(/深夜|半夜|夜晚|夜幕|午夜|白昼|正午|midnight|at night/gi,strTime(style.time),'统一时段');
    }
    return t;
  }
  function strTime(t){return t==='dusk'?'傍晚':t==='overcast'?'阴天':'夜间'}
  if(style.stageOnly)notes.add('以调度重构画面，原分镜文字未改');
  if(master)notes.add('母图只取布景，需复核是否带入旧光线或招牌');
  const source=style.stageOnly?'':scrub(original);
  const cleaned=parts.map(scrub);
  return {source,parts:cleaned,notes:[...notes]};
}
function chatDraft(p,s,text,saved){
  if(!/镜头|分镜|第.{1,4}镜|画面|画风|太暗|曝光|提亮|布光|美术|招牌|店名|霓虹|打光|色调/.test(text))return null;
  const warm=/太暗|提亮|明亮|通透|治愈|暖调/.test(text)&&!/(?:不要|不必|别|无需)(?:再)?(?:提亮|明亮|暖调)/.test(text);
  const noSign=/去掉招牌|不要招牌|不显示招牌|无招牌/.test(text);
  const noNeon=/[不禁止去别无].{0,4}霓虹|招牌重复|重复店名|对面.{0,8}招牌/.test(text);
  if(!warm&&!noSign&&!noNeon&&!/美术指导|美术规范|美术质检|布光|画面质检/.test(text))return null;
  if(/取消|暂不|不要改|先不改|无需|不调整/.test(text))return {readOnly:true};
  const a=saved?.art||{},base=a.scope==='shot'?normalize(a.profile):state(p).profile;
  const mood=/悬疑/.test(text)?'tension':/轻喜/.test(text)?'joy':a.mood||'auto';
  if(!warm&&!noNeon&&!noSign&&mood===(a.mood||'auto'))return {readOnly:true};
  const profile=warm?normalize({...presets.warm,preset:'warm',shop:base.shop,decor:base.decor}):
    base.preset==='original'?normalize({preset:'natural'}):{...base};
  if(base.signMode==='hidden')profile.signMode='hidden';
  if(noNeon||noSign){profile.banNeon=true;profile.signMode=noSign||profile.signMode==='hidden'?'hidden':'unique'}
  return {art:{...a,scope:'shot',profile,mood},label:presets[profile.preset].label};
}
module.exports={resolve,direct,save,normalize,state,catalog,chatDraft};
