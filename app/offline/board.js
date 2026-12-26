'use strict';
const {hash,str,active,unique,list}=require('./role-director');
const {bindingKey}=require('./casting');
const fields=['age','body','face','hair','traits','relations'];
const garments=['upper','lower','shoes','accessories','fabric'];
const poses=['站立','坐姿','行走','回头'];
const expressions=['平静','微笑','愤怒','悲伤','惊讶'];
const frame=l=>l?.angle?.endsWith('全身')?'全身':'半身';
const direction=l=>l.angle==='全身'?'正面':String(l.angle||'待核对').replace(/全身$/,'');
const label=l=>l?[l.outfit,direction(l),frame(l),l.expression,l.pose||'站立'].join(' · '):'基础定妆照';
const digest=(c,l)=>hash([c.name,c.identity,c.appearance,c.profile,c.suits?.find(s=>s.name===l?.outfit)]);
const outdated=(c,t,v)=>!!(t?.look&&v?.design&&v.design!==digest(c,t.look));
const clean=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,str(obj?.[k],120)]));
const current=t=>t?.versions.find(v=>v.id===t.selected);
function save(c,b){
  const name=str(b.outfit,80),expression=str(b.expression,40),pose=str(b.pose,40);
  if(!name||!expression||!pose)throw Error('请指定服装、表情及动作');
  const colors=Array.from({length:5},(_,i)=>str(b.colors?.[i],12));
  if(colors.some(x=>x&&!/^#[a-f0-9]{6}$/i.test(x)))throw Error('色卡请逐项填入 #RRGGBB 或留空');
  const suit={name,...clean(b,garments),colors};
  c.profile=clean(b,fields);
  c.suits=[...(c.suits||[]).filter(s=>s.name!==name),suit];
  c.outfits=unique([...list(c.outfits),name]);
  c.combos=[...(c.combos||[]).filter(x=>x.outfit!==name||x.pose!==pose||x.expression!==expression),{outfit:name,pose,expression}];
  c.preferred={outfit:name,expression,pose};
}
function describe(c,l){
  const suit=c.suits?.find(s=>s.name===l?.outfit);
  const lines=[
    ...fields.map((k,i)=>c.profile?.[k]&&['年龄段','身高体型','脸型','发型','特征','关系'][i]+'：'+c.profile[k]),
    ...garments.map((k,i)=>suit?.[k]&&['上衣','下装','鞋','配饰','材质细节'][i]+'：'+suit[k]),
    suit?.colors.some(Boolean)&&'配色：'+suit.colors.filter(Boolean).join('、')
  ];
  return lines.filter(Boolean).join('；');
}
function bound(p,shot,slug){
  const map=p.studio.compositions||{};
  return map[JSON.stringify([Number(shot.episode||1),'shot',shot.id,slug])]||
    (shot.sceneId&&map[JSON.stringify([Number(shot.episode||1),'scene',shot.sceneId,slug])]);
}
function bind(p,ep,b,available,anchor){
  const s=p.studio,c=active(p).find(c=>c.slug===b.slug),h=p.shots.find(h=>h.id===b.shotId&&Number(h.episode||1)===ep);
  if(!h||!c||b.scene&&!h.sceneId||c.review&&!s.verified?.[ep]?.[c.slug])throw Error('请先核对镜头与身份');
  const t=s.slots[b.key],v=current(t);
  if(!t?.look||t.slug!==c.slug||!v||v.id!==b.version||v.anchorId!==anchor(p,c)?.id||
    v.slug&&v.slug!==c.slug||v.projectId&&v.projectId!==p.id||outdated(c,t,v)||!available(v)||!available(anchor(p,c)))throw Error('造型或锚点已变化，请重新选用');
  const k=JSON.stringify([ep,b.scene?'scene':'shot',b.scene?h.sceneId:h.id,c.slug]);
  const items=b.scene?p.shots.filter(x=>x.sceneId===h.sceneId&&Number(x.episode||1)===ep):[h];
  (s.compositions??={})[k]={key:t.key,version:v.id,anchorId:v.anchorId,look:t.look,scene:!!b.scene};
  for(const x of items){
    const group=bindingKey(x);
    s.bindings[group]=unique([...(s.bindings[group]||(x.confirmed?x.castIds:[])||[]),c.slug]);
  }
}
module.exports={frame,direction,label,digest,outdated,save,describe,bound,bind,poses,expressions};
