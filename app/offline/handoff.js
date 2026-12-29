'use strict';
// Screen position is not anatomical handedness. Only the hand-insert is allowed
// to advance the holder. The other two shots must end before / start after it.
const {check,sha}=require('./motion-plan');
const policy='handoff-v17';
const stages=['递方持有','推近未交','双方接触','接方持稳','递方撤离','接方回应'];
function contract(d){
  check(d.cast?.length===2&&new Set(d.cast.map(a=>a.slug)).size===2&&[0,1].includes(d.sender)&&d.receiver===1-d.sender,'需要唯一的递方和接方');
  const name=i=>d.cast[i].name,side=i=>i?'右':'左';
  const send=d.sendHand||(d.sender?'左手':'右手'),take=d.takeHand||(d.receiver?'左手':'右手');
  check([send,take].every(x=>['左手','右手'].includes(x)),'请选择角色本人的用手');
  const direction=side(d.sender)+'→'+side(d.receiver);
  const states=[0,1,2,3,4,5].map(phase=>({
    phase,label:stages[phase],prop:d.prop,holder:d.cast[phase<3?d.sender:d.receiver].slug,
    senderTouch:phase<=3,receiverTouch:phase>=2,send,take,direction
  }));
  const segments=[[0,1],[1,2,3,4],[4,5]].map((order,i)=>({
    shot:i+1,states:order.map(k=>states[k]),ownerChange:i===1,
    lens:['固定双人中景','固定桌面手部特写','固定单人胸上近景'][i]
  }));
  const axis='同一侧固定机位，画左'+name(0)+'、画右'+name(1)+'。仅'+name(d.sender)+'的'+send+'递，'+name(d.receiver)+'的'+take+'接，传递方向'+direction+'，非参与手不碰物件。';
  const lock={policy,axis,stages:states,segments,direction,prop:d.prop,sender:d.cast[d.sender].slug,receiver:d.cast[d.receiver].slug};
  validate(lock);
  return lock;
}
function validate(lock){
  const list=lock.segments;
  check(list?.length===3&&lock.sender!==lock.receiver,'交接场次不完整');
  const changes=[];
  for(const [i,segment] of list.entries()){
    const states=segment.states;
    check(segment.shot===i+1&&states.length>=2&&segment.ownerChange===(i===1),'只允许第二镜交接');
    if(i)check(sha(list[i-1].states.at(-1))===sha(states[0]),'前后接点状态不一致');
    for(const [n,s] of states.entries()){
      check(sha(s)===sha(lock.stages[s.phase])&&s.prop===lock.prop&&s.direction===lock.direction&&
        s.send===lock.stages[0].send&&s.take===lock.stages[0].take,'道具、方向或用手改变');
      check(s.senderTouch===(s.phase<=3)&&s.receiverTouch===(s.phase>=2)&&
        s.holder===(s.phase<3?lock.sender:lock.receiver),'脱手、重新抓取或过早转移');
      if(n){
        check(s.phase===states[n-1].phase+1,'动作倒退或跳步');
        if(s.holder!==states[n-1].holder)changes.push(i);
      }
    }
  }
  check(changes.length===1&&changes[0]===1&&list[0].states.at(-1).phase===1&&list[2].states[0].phase===4&&list[2].states.at(-1).phase===5,'交接次数或位置错误');
}
function beats(d,plan){
  const lock=contract(d),{send,take}=lock.stages[0];
  const from=d.sender?'右':'左',to=d.receiver?'右':'左';
  const a=from+'方的'+send,b=to+'方的'+take,obj=d.prop;
  const entry=a+'独自持有'+obj+'，物品平放在桌面靠'+from+'侧。';
  const ready=a+'按住桌面中央的'+obj+'，'+b+'在旁相距两指，尚未碰到。';
  const done=b+'独自握住'+obj+'，'+a+'已退出，接方另一只手一直垂下。';
  const rows=plan.rows;
  rows[0].start=entry;rows[0].end=rows[1].start=ready;
  rows[1].end=rows[2].start=done;
  for(const [i,s] of rows.entries())s.lens=lock.segments[i].lens;
  rows[0].beats=[
    {start:0,end:1.3,action:'两人目光从彼此移至桌面。'+entry},
    {start:1.3,end:4.4,action:a+'贴着物件平稳推到中央，手指不离物件。接收者只注视，末尾才伸手靠近。'},
    {start:4.4,end:5,action:ready+'本镜到这里为止，只有递方接触，绝不松开。'}
  ];
  rows[1].beats=[
    {start:0,end:.7,action:ready+'以同一景别连续拍摄，切勿再次推近。'},
    {start:.7,end:1.9,action:b+'平稳靠近，指尖按稳物件的另一侧。短暂共同接触。'},
    {start:1.9,end:3.1,action:a+'只松开一次，沿原路彻底退出，不再回来。接方抓稳。'},
    {start:3.1,end:4,action:done+'物件沿原方向移动几厘米后举离桌面，不回摆。'}
  ];
  rows[2].beats[0].action='只拍接方眼睛与表情，已接稳的物件和双手始终在画面下沿之外。接方从物件抬眼望向画外'+from+'侧。';
  rows[2].beats.at(-1).action='闭口等待回答，维持眼神张力和自然呼吸，保持头部大小与位置。';
  return {...plan,axis:lock.axis,lock};
}
function note(i){
 return [
 '镜头只负责建立和推近。第一帧物件在递方一侧，接方的手尚未伸出，最后保留可见间隙。双手、物件与桌面都清楚可见。',
 '只有一件实物、左右各一只手，交接只发生一次。固定俯斜特写，袖口从画面两边进入，整个过程只看桌面、手、物件，不露人脸。',
 '画面只有接收者，眼平肩部以上近景，嘴部无遮挡，下巴完整入画，目光朝递方。道具与双手始终在画外，不重演交接。'
 ][i];
}
module.exports={contract,validate,beats,note,policy,stages};
