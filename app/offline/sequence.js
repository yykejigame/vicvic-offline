'use strict';
const {check,sha}=require('./motion-plan');
// Shot grammar is independent of genre, novel, actor names and presentation length.
function board(shots){
  const rooms=new Map(),seen=new Set();
  return shots.map((s,i)=>{
    const x=s.beat??s,prev=shots[i-1]?.beat??shots[i-1],scene=x.scene||s.sceneId||'';
    const cast=x.castIds||x.cast||[],names=x.cast||[];
    const arrived=!prev||scene!==(prev.scene||prev.sceneId);
    const room=rooms.get(scene)||{first:i+1,axis:new Map(),count:0};
    const returning=arrived&&room.count>0,warnings=[];
    if(arrived&&i>0&&i+1<shots.length&&(shots[i+1].beat??shots[i+1]).scene===prev.scene)
      warnings.push('单镜离场又切回，请交代转场动机');
    let flip=false;
    for(let a=0;a<cast.length;a++)for(let b=a+1;b<cast.length;b++){
      const pair=JSON.stringify([cast[a],cast[b]].sort());
      if(room.axis.has(pair)&&room.axis.get(pair)!==cast[a])flip=true;
      if(!room.axis.has(pair))room.axis.set(pair,cast[a]);
    }
    if(flip)warnings.push('同场左右颠倒，先用全景交代换位或调整排序');
    if(i>1&&Number.isFinite(x.source)&&x.source<prev?.source)warnings.push('原文顺序回跳，请核对是否有意倒叙');
    const repeated=!arrived&&x.speaker&&x.speaker===prev?.speaker;
    if(repeated)warnings.push('同一人连续发言，考虑合镜或接听者反应');
    const sameGroup=!arrived&&JSON.stringify(prev?.castIds||prev?.cast)===JSON.stringify(cast);
    const kind=!i?'冲突切入':arrived?(returning?'回到原场':'建立空间'):
      x.line?(repeated?'承接发言':'正反打'):sameGroup?'动作细节':'人物入场';
    const camera=x.line?'dialogue':arrived||!sameGroup?'observe':'detail';
    const axis=names.length>1?'画面从左向右依次为'+names.join('、')+'，保持原机位所在一侧。':'延续上镜的视线方向。';
    const continuity=arrived?(returning?'回到第'+room.first+'镜的原场景和光向，不改变空间位置。':'先建立本场人物和环境的空间关系。'):
      '承接上镜落点：'+String(prev?.end||'保持站位、服装和道具').slice(0,110)+'。不要把人物重置到起始姿势。';
    const key=sha([scene,cast,kind,axis,continuity]);
    seen.add(scene);room.count++;rooms.set(scene,room);
    return {number:i+1,kind,sceneNo:[...seen].indexOf(scene)+1,first:room.first,axis,flip,camera,
      continuity,key,warnings};
  });
}
function forShot(p,ep,s){
  const list=(p.shots||[]).filter(t=>t.episode===ep&&t.beat);
  return board(list)[list.findIndex(t=>t.id===s.id)];
}
// Once an opening pose has been used, a new scene may not silently reset a later action.
const diff=(a,b)=>{
  let s=0,n=0;
  for(let i=0;i<a.length;i+=2){s+=Math.abs(a[i]-b[i]);n++}
  return s/n;
};
function inspect(buffer,rows){
  const stride=54*96,rate=5;
  const frame=t=>buffer.subarray(Math.floor(t*rate)*stride,(Math.floor(t*rate)+1)*stride);
  const history=[];
  return rows.map((r,index)=>{
    const head=frame(r.at+.2),exits=[],start=r.at;
    check(head.length===stride&&frame(start+r.seconds-.25).length===stride,'缺少画面采样');
    let prior=frame(start),flow=[],maxDiff=0;
    for(let k=1;k<r.seconds*rate;k++){
      const f=frame(start+k/rate),d=diff(prior,f);prior=f;
      flow.push(d);maxDiff=Math.max(maxDiff,d);
    }
    const mid=flow.slice().sort((a,b)=>a-b)[Math.floor(flow.length/2)];
    for(let i=0;i<flow.length;i++){
      if(flow[i]>Math.max(27,mid*3.2)&&flow[i]>=(flow[i-1]||0)&&flow[i]>=(flow[i+1]||0)&&(!exits.length||((i+1)*200-exits.at(-1))>=600))exits.push((i+1)*200);
    }
    const same=history.filter(t=>t.sceneNo===r.sceneNo).map(t=>({n:t.n,d:diff(head,t.head)})).sort((a,b)=>a.d-b.d)[0];
    const join=index?diff(head,history.at(-1).tail):0;
    history.push({head,tail:prior,n:r.number,sceneNo:r.sceneNo});
    return {changes:exits,peak:Math.round(maxDiff),transition:Math.round(join),
      reset:same&&same.d<19&&join>same.d*1.35&&join>17?same.n:null};
  });
}
module.exports={board,forShot,inspect};
