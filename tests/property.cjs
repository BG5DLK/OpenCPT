const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const seed=Number(process.argv[2]??20261206)>>>0;
let state=seed, handled=1000;
const origin=1760000000000;
function integer(lo,hi) {
  state=(Math.imul(1664525,state)+1013904223)>>>0;
  return lo+Math.floor((state/4294967296)*(hi-lo+1));
}
const pick=choices=>choices[integer(0,choices.length-1)];
const doc={getElementById:()=>null,addEventListener(){}};
const context={document:doc,module:{exports:{}},performance:{now:()=>handled,timeOrigin:origin},
  crypto:require('node:crypto').webcrypto,TextEncoder};
const html=fs.readFileSync(path.join(__dirname,'..','CPT_revised.html'),'utf8');
const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
vm.runInNewContext(source+'\n'+'',context);
const app=context.module.exports;
const rowsOf=(n,make)=>Array.from({length:n},(_,i)=>make(i));
const count=(rows,fn)=>rows.filter(fn).length;
const checkFinite=metrics=>{
  assert.ok(metrics.every(m=>m.estimate===null||Number.isFinite(m.estimate)));
  assert.equal(new Set(metrics.map(m=>[m.metric_id,m.condition_type,m.condition_value].join('|'))).size,metrics.length);
};
function forCases(n,group,fn) {
  let i=0;
  try { for(;i<n;i++) fn(i); }
  catch(e) { console.error('Reproduce: node tests/property.cjs '+seed+' (group '+group+', case '+i+')'); throw e; }
  console.log('PASS '+group+' '+n+' (seed '+seed+')');
}
forCases(10000,'input timing and pointer cases',i=>{
  const offset=integer(1,400), at=integer(900,1500);
  handled=at;
  const form=i%8;
  const ev=[
    {timeStamp:at-offset,type:'keydown'},
    {timeStamp:origin+at-offset,type:'keydown'},
    {timeStamp:at+offset,type:'keydown'},
    {timeStamp:Infinity,type:'keydown'},
    {timeStamp:at,type:'keydown',repeat:true},
    {timeStamp:at-offset,type:'pointerdown',button:2,isPrimary:true},
    {timeStamp:at-offset,type:'pointerdown',button:0,isPrimary:false},
    {timeStamp:at,type:'pointerdown',button:0,isPrimary:true}
  ][form];
  const expectedTime=[at-offset,at-offset,null,at,at,at-offset,at-offset,at][form];
  const expectedClass=['accepted','accepted','invalid_timestamp','accepted','key_repeat','ignored_pointer','ignored_pointer','accepted'][form];
  const s={inputs:[]};
  let calls=0;
  const actual=app.Data.input(s,ev,()=>({id:'t',t0:500}),()=>{calls++;return 'accepted';});
  assert.equal(actual,expectedClass);
  assert.equal(calls,expectedClass==='accepted'?1:0);
  assert.equal(s.inputs[0].event_time_perf_ms,expectedTime);
  assert.equal(s.inputs[0].event_handled_perf_ms,at);
  if(form===7) assert.equal(s.inputs[0].event_reason,null);
});
const cfg={trials:360,practiceTrials:10,blockSize:60,seed:'default',paradigm:'cpt-x',rule:'go',rate:20,
  targetChar:'X',cueChar:'A',dur:250,isi:1000,isiMin:1000,isiMax:4000,isiVar:'tiers',
  pAX:40,pAY:10,pBX:10,pBY:40,csi:500,audioDur:500,soa:1540};
forCases(1200,'frozen stimulus draws',i=>{
  const n=integer(20,135), paradigm=['cpt-x','cpt-ax','cpt-ip','iva-av'][i%4];
  const settings={...cfg,trials:n,paradigm,rate:integer(5,95),blockSize:integer(10,70),seed:seed+'-'+i};
  const a=app.makeEvents(settings,'test'),b=app.makeEvents(settings,'test');
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.equal(a.length,paradigm==='cpt-ax'?2*n:n);
  if(paradigm==='cpt-x'){
    assert.equal(count(a,e=>e.stim==='X'),Math.max(1,Math.min(n-1,Math.round(n*settings.rate/100))));
    assert.ok(a.every(e=>[1000,2000,4000].includes(e.isi)&&e.isGo===(e.stim==='X')));
  } else if(paradigm==='cpt-ax') {
    assert.ok(a.every((e,j)=>j%2?e.kind==='probe'&&e.pairType===a[j-1].pairType&&e.block===a[j-1].block&&e.isGo===(e.pairType==='AX'):e.kind==='cue'&&e.isi===500));
  } else if(paradigm==='cpt-ip') {
    assert.ok(!a[0].isGo);
    assert.ok(a.slice(1).every((e,j)=>e.isGo===(e.stim===a[j].stim)));
  } else {
    for(const block of new Set(a.map(e=>e.block))) for(const demand of ['high-target','low-target']){
      const group=a.filter(e=>e.block===block&&e.demand===demand);
      const rate=settings.rate/100;
      assert.equal(count(group,e=>e.modality==='visual'),Math.ceil(group.length/2));
      assert.equal(count(group,e=>e.isGo),Math.round(group.length*(demand==='high-target'?rate:1-rate)));
      assert.ok(group.every(e=>e.dur+e.isi===1540));
    }
  }
});
function behavior(n,i,deep=false) {
  const rows=rowsOf(n,ordinal=>{
    const isGo=integer(0,1)===1, phase=integer(0,12)===0?'practice':'test';
    const state=pick(['completed','completed','completed','interrupted','technical_invalid','not_presented']);
    const responded=integer(0,4)>0;
    const outcome=isGo?(responded?'hit':'miss'):(responded?'fa':'cr');
    const rt=responded?integer(0,1249):null;
    return {kind:'probe',id:'t'+ordinal,block:Math.floor(ordinal/60),segment:1+Math.floor(ordinal/60),ordinal,
      softwareOnset:ordinal*2000,activeOnsetMs:ordinal*2000,state,phase,isGo,outcome,rt,early:rt!==null&&rt<100};
  });
  const expected=rows.filter(t=>t.state==='completed'&&t.phase===(rows.some(t=>t.phase==='test')?'test':'practice'));
  const report=app.computeMetrics({...cfg,trials:n},rows,false,!deep);
  const targets=count(expected,t=>t.isGo);
  assert.equal(report.n,expected.length);
  assert.equal(report.nGo,targets);
  assert.equal(report.nNogo,expected.length-targets);
  assert.equal(report.hits+report.misses,report.nGo);
  assert.equal(report.fas+report.crs,report.nNogo);
  assert.equal(report.rtArr.length,count(expected,t=>t.outcome==='hit'&&t.rt>=100));
  if(targets) assert.ok(Math.abs(report.missRate-report.misses/targets*100)<1e-10);
  else assert.equal(report.missRate,null);
  if(deep) checkFinite(report.metrics);
}
forCases(10000,'scoring trajectory cases',i=>behavior(integer(1,18),i,i%25===0));
forCases(100,'full-size scoring sessions',i=>behavior(360,i,true));
forCases(1000,'real runner out-of-order boundary fixtures',i=>{
  const runner=new app.Runner(cfg,{subject:'QA'});
  runner.phase='test';
  const previous={id:'p',kind:'probe',isGo:true,phase:'test',state:'completed',onset:100,softwareOnset:100,
    responseWindowClosedAt:200,segment:1,outcome:'miss'};
  const current={id:'c',kind:'probe',isGo:false,phase:'test',state:'presented',onset:200,softwareOnset:200,
    segment:i%3===0?2:1,previous};
  runner.openWin=current;runner.events=[previous,current];
  const marks=[integer(95,210),200,integer(100,210),integer(100,210)];
  handled=250;
  for(const timeStamp of marks) runner.recordResponse({type:'keydown',timeStamp},'space');
  const before=marks.filter(t=>t>=100&&t<200&&current.segment===1);
  assert.equal(previous.responsePerfMs,before.length?Math.min(...before):undefined);
  assert.equal(current.responsePerfMs,200);
});
