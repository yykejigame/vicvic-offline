'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const C=require(root+'/cut-inspector'),P=require(root+'/seam-planner'),H=require(root+'/handoff');
const Lab=require(root+'/scene-lab'),L=require(root+'/local-conform');
const d={prop:'信封',goal:'甲交给乙',cast:[{slug:'a',name:'甲'},{slug:'b',name:'乙'}],sender:0,receiver:1,style:'自然',fragments:[],scene:'走廊'};
const script={motivation:'疑问',reaction:'皱眉',line:'你怎么找到的？'};
const plan=Lab.direct(d,script),rev=Lab.direct({...d,sender:1,receiver:0},script);
assert.equal(plan.lock.direction,'左→右');assert.equal(rev.lock.direction,'右→左');
assert.deepEqual(plan.lock.segments.map(s=>s.ownerChange),[false,true,false]);
assert.equal(plan.lock.stages.filter(s=>s.senderTouch===false).length,2);
for(const f of [x=>x.segments[0].states.push(x.stages[2]),x=>x.stages[4].senderTouch=true,
 x=>x.segments[1].states.reverse(),x=>x.stages[5].take='另一只手',x=>x.stages[1].direction='reverse',
 x=>x.stages[3].holder=x.sender,x=>x.stages[3].prop='另一件道具']){
 const altered=structuredClone(plan.lock);f(altered);assert.throws(()=>H.validate(altered));
}
for(const r of plan.rows){assert.equal(r.beats[0].start,0);assert.equal(r.beats.at(-1).end,r.seconds)}
console.log('PASS phase and hand locks both directions; replay, reversal, extra ownership and prop changes blocked');
const parent={plan,frames:[{},{},{}],videos:[{},{},{}]};
const profile=P.profile(parent);
const observations=t=>Array.from({length:450},(_,f)=>({mad:t.includes(f)?55:1,area:t.includes(f)?.62:.02,bias:0}));
const meta={fps:30,offset:.021};
const ds=observations([150,234,270,305]),scan=C.classify(ds,meta,profile.marks);
assert.deepEqual(scan.extra,[234,305]);
assert.equal(scan.edges[1].pts,7.821);assert.equal(scan.edges[3].pts,10.188);
assert.equal(C.classify(observations([150,270]),meta,profile.marks).extra.length,0);
assert.deepEqual(C.classify(observations([150]),meta,profile.marks).missing,[270]);
const rows=[{frame:118,hands:2,gap:6},{frame:128,hands:2,gap:2},{frame:134,hands:2,gap:1.5},
 {frame:136,hands:2,gap:1.8},{frame:148,hands:2,gap:5},{frame:175,hands:2,gap:6},
 {frame:183,hands:2,gap:4},{frame:195,hands:2,gap:1},{frame:199,hands:2,gap:1.3},
 {frame:210,hands:2,gap:6},{frame:222,hands:2,gap:12},{frame:231,hands:2,gap:17},
 {frame:237,hands:2,gap:7},{frame:267,hands:1},{frame:273,hands:2,gap:4}];
const a=P.measure(profile,scan,rows);
assert(a.proposal.premature&&a.proposal.release);assert(a.notes.some(t=>/重新靠近/.test(t.reason)));assert(a.notes.some(t=>/双手/.test(t.reason)));
const early=[0,3,6,9,12,21,24,27,30,33,36,39].map(frame=>({frame,gap:frame<=24?1:11,hands:2}));
const opening=P.propose(profile,scan,[...early,...rows]);
assert(opening.early&&opening.edits[0].in>20);
assert(!P.propose(profile,scan,[]).early);
const cut=P.edit(profile,{scan,stamp:'x'},a.proposal.edits);
assert.equal(cut.events.length,3);assert.equal(cut.prelap,8);
const track=Buffer.alloc(451*6400);
track.writeInt16LE(19000,(profile.on*1600+Math.round(cut.audioOrigin*48000))*4);
const sound=L.soundtrack(track,cut);
assert.equal(sound.length,cut.frames*6400);
assert.equal(sound.readInt16LE((cut.events[2].at+profile.on-cut.events[2].from)*6400),19000);
assert(!P.propose(profile,C.classify(observations([150,270,325]),meta,profile.marks),rows).safe);
assert.throws(()=>P.edit(profile,{scan},[{in:0,out:140},{in:155,out:255},{in:305,out:450}]));
const guardVoice=structuredClone(profile);
guardVoice.active=P.voiceRange(profile,Array.from({length:180},(_,i)=>i>=45&&i<guardVoice.off-guardVoice.ranges[2][0]-4?-14:-62));
assert(P.safeTalk(guardVoice,guardVoice.on+2,guardVoice.off));
assert(!P.safeTalk(guardVoice,guardVoice.on+7,guardVoice.off));
assert(!P.safeTalk({...guardVoice,active:{first:guardVoice.on,end:guardVoice.off-3}},guardVoice.on+2,guardVoice.off));
assert(!P.safeTalk({...guardVoice,active:{first:guardVoice.on+5,end:guardVoice.off+4}},guardVoice.on,guardVoice.off));
assert(!P.safeTalk(profile,profile.on+2,profile.off));
const tight=P.edit(guardVoice,{stamp:'test',scan:{...scan,extra:[]}},[{in:10,out:135},{in:160,out:210},{in:guardVoice.on+2,out:guardVoice.off,zoom:1.26}]);
assert.equal(tight.prelap,11);
assert(tight.events[2].from-tight.prelap<=guardVoice.on);
const proof={digest:'fixed',contacts:[1,2,4,4],axis:true,identity:true,hand:true,prop:true,speech:true};
const accepted={digest:'fixed',perfectCount:true,scan:{extra:[]}};
for(const bad of [{digest:'expired'},{contacts:[3,2,4,4]},{contacts:[1,2,4,3]},{axis:false},{hand:false},{prop:false},{identity:false},{speech:false}])assert.throws(()=>P.review(accepted,{...proof,...bad}));
assert.equal(P.review(accepted,proof).digest,'fixed');
console.log('PASS 4 transitions separated from 2 planned; voice samples retained; receipt needs all 5 human checks');
