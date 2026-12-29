'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const A=require(dir+'/av-sync'),Seq=require(dir+'/sequence'),C=require(dir+'/local-conform'),Lab=require(dir+'/scene-lab');
const actor={slug:'p',name:'甲',voice:'自然',side:'中',look:'深色'},b={slug:'q',name:'乙',voice:'轻快',side:'左',look:'浅色'};
const score={cast:[actor],lines:[{slug:'p',on:800,off:5100}]};
function signals(delta,drift=false){
  const data=new Float32Array(24000*6);
  const ms=[830,1070,1460,1840,2370,2630,3080,3420,3890,4210,4610,5050];
  const amp=t=>Math.max(0,...ms.map((c,i)=>(1-Math.abs(c-t)/(65+40*(i%3)))*(.53+.1*(i%5))));
  for(let i=0;i<data.length;i++)data[i]=.3*amp(i/24)*(i%2?1:-1);
  const probe={audio:true,samples:Array.from({length:180},(_,i)=>{
    const t=Math.round(i*1000/30);
    return {ms:t,mouths:[[.52,.34,.08,0,.02+.2*amp(t-(drift&&t>2900?-delta:delta))]]};
  })};
  return {probe,data};
}
for(const value of [120,-160,0]){
  const {probe,data}=signals(value);
  const answer=A.analyze(probe,score,data);
  assert.equal(answer.eligible,value!==0);
  assert(Math.abs(answer.recommendedMs-value)<=20);
  const src=Buffer.alloc(6000*48*4);
  for(let i=0;i<data.length;i++)for(const ch of [0,2,4,6])src.writeInt16LE(Math.round(data[i]*32000),i*8+ch);
  const edit={frames:180,events:[{at:0,frames:180,from:0,shiftMs:answer.recommendedMs}]};
  if(value)assert.throws(()=>C.soundtrack(src,edit));
  else assert.equal(C.soundtrack(src,edit).length,src.length);
  const corrected=Float32Array.from(data,(_,i)=>data[i-answer.recommendedMs*24]||0);
  const after=A.analyze(probe,score,corrected);
  assert(after.offset!=null&&Math.abs(after.offset)<=20);
  console.log('PASS controlled input',value,'ms ->',answer.recommendedMs,'ms; measured residual',after.offset,'ms');
}
const changed=signals(140,true),still=signals(120);
assert(!A.analyze(changed.probe,score,changed.data).eligible);
assert(!A.analyze(still.probe,score,new Float32Array(still.data.length)).eligible);
assert(!A.analyze(still.probe,{...score,cast:[actor,b]},still.data).eligible);
assert(!A.analyze(still.probe,{...score,lines:[...score.lines,...score.lines]},still.data).eligible);
const huge=signals(340);assert(!A.analyze(huge.probe,score,huge.data).eligible);
const story=[['lobby',['p','q']],['street',['q']],['lobby',['q','p']],['lobby',['q','p']]].map(([scene,cast],i)=>({beat:{scene,cast,castIds:cast,end:'到门口',speaker:'',line:''},id:'s'+i,episode:1}));
const cues=Seq.board(story);
assert(cues[2].flip&&cues[1].warnings.length&&cues[2].first===1);
assert.equal(cues[3].camera,'detail');
const frame=54*96,buf=Buffer.alloc(frame*20,120);
buf.fill(30,0,frame*5);buf.fill(30,frame*10,frame*15);
const sensors=Seq.inspect(buf,[{number:1,sceneNo:1,at:0,seconds:2},{number:2,sceneNo:1,at:2,seconds:2}]);
assert.equal(sensors[1].reset,1);assert(sensors[0].changes.length);
const rows=[{number:1,at:0,seconds:6,spoken:true,timing:[[1000,2900]],sync:{activity:[[900,3100]],activeStart:900,activeEnd:3100,eligible:false},sceneNo:1},
 {number:2,at:6,seconds:5,spoken:false,timing:[],sceneNo:1}];
const audit={key:'x',rows};
const valid=[{number:1,in:5,out:171,cover:{number:2,at:130,from:3}},{number:2,skip:true}];
const verify=list=>C.validate(audit,list),candidate=verify(valid);
assert.equal(candidate.frames,166);assert.equal(candidate.events[0].parts.length,2);
for(const bad of [{skip:true},{shiftMs:120},{out:45},{in:-1},{zoom:4},{cover:{number:2,at:165,from:20}}])assert.throws(()=>verify([{...valid[0],...bad},valid[1]]));
assert.throws(()=>verify([valid[0],{number:2,in:0,out:100}]));
assert.throws(()=>verify([...valid].reverse()));
rows[1].sceneNo=2;assert.throws(()=>verify(valid));
const d={prop:'一封信',cast:[actor,b],sender:0,receiver:1,fragments:['来信'],goal:'交给对方',scene:'厅',style:'室内'};
const p=Lab.direct(d,{motivation:'来信',reaction:'皱眉',line:'你从哪找到的？'});
assert.equal(p.rows[0].end,p.rows[1].start);assert.equal(p.rows[1].end,p.rows[2].start);
assert.deepEqual(p.rows.map(r=>r.seconds),[5,4,6]);
assert(p.rows.slice(0,2).every(r=>!r.speech));assert.equal(p.rows[2].speech.lines[0].actor,b.slug);
assert.throws(()=>Lab.direct(d,{}));
console.log('PASS ambiguous/occluded/edge/silent abstain; axis, reset, guarded edits, cutaways, state handoff');
