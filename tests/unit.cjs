const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
function load(filename, supplement='', globals={}) {
  const code=fs.readFileSync(filename,'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const context={document:{getElementById:()=>null,addEventListener(){}},module:{exports:{}},...globals};
  vm.runInNewContext(code.replace("if (typeof document !== 'undefined') init();","")+'\n'+supplement,context,{filename});
  return context.module.exports;
}
let passed=0;
function check(name,fn) {fn(); passed++; console.log('PASS '+name);}
const cpt=load(path.join(root,'CPT_revised.html'));

const appr=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,a+' vs '+b);

const cCfg={trials:20,paradigm:'cpt-x',rule:'go',isi:1000,isiMin:1000,isiMax:4000,isiVar:'tiers',targetChar:'X',
  dur:250,blockSize:10,rate:20,practiceTrials:4,seed:'frozen-seq',pAX:40,pAY:10,pBX:10,pBY:40,cueChar:'A',
  csi:500,audioDur:500,soa:1540};
const ev=(outcome,isGo,rt,options={})=>({kind:'probe',state:'completed',phase:'test',outcome,isGo,rt,block:0,segment:1,...options});

const metric=(m,id,type='overall',key='')=>m.metrics.find(x=>x.metric_id===id&&x.condition_type===type&&x.condition_value===key);

check('CPT completion and class conservation, repeat rows excluded, early accuracy retained',()=>{
  const events=[ev('hit',true,60,{early:true}),ev('miss',true),ev('fa',false,220),ev('cr',false),
    ev('hit',true,280,{state:'not_presented'}),ev('hit',true,350,{state:'technical_invalid'}),{kind:'extra',phase:'test'}];
  const m=cpt.computeMetrics(cCfg,events,true);
  assert.equal(m.n,4); assert.equal(m.hits,1); assert.equal(m.rtMean,null); assert.equal(m.extra,1);
  assert.equal(metric(m,'omission_rate').status,'caution'); assert.equal(metric(m,'omission_rate').estimate,.5);
  const q=cpt.computeDataQuality(cCfg,events,m);
  assert.equal(q.completedRecords,5); assert.equal(q.observedRecords,6);
  assert.equal(q.extraResponses,1);
});
check('CPT log-linear extreme values, asymmetric β and null empty class',()=>{
  const m=cpt.computeMetrics(cCfg,[ev('hit',true,300),ev('hit',true,450),ev('cr',false),ev('cr',false),ev('cr',false)],false);
  appr(m.dPrime,2.1177709464777092); appr(m.c,0.09146390713715324);
  appr(m.beta,1.2137316295023652);
  assert.equal(cpt.computeMetrics(cCfg,[ev('hit',true,300)],false).dPrime,null);
  assert.equal(cpt.computeMetrics(cCfg,[],false).pH,null);
  for(const responds of [false,true]) {
    const trials=Array.from({length:360},(_,i)=>i<324
      ? ev(responds?'hit':'miss',true,responds?300:null)
      : ev(responds?'fa':'cr',false,responds?300:null));
    const both=cpt.computeMetrics(cCfg,trials,false);
    appr(both.dPrime,responds?.7488194237:-.7488194237);
    for(const id of ['d_prime','criterion_c','beta']) {
      assert.equal(metric(both,id).status,'invalid');
      assert.equal(metric(both,id).reason,'constant_response_pattern');
    }
    assert.equal(both.hitRate,responds?100:0);
    assert.equal(both.faRate,responds?100:0);
  }
});

check('Type 7, sample SD, MAD, Wilson and finite missing moments',()=>{
  const d=cpt.Stats.dist([100,200,300,400,500]);
  assert.equal(d.median,300); assert.equal(d.p90,460); assert.equal(d.iqr,200); assert.equal(d.mad,100);
  appr(d.sd,158.11388300841898); appr(d.excess_kurtosis,-1.2); assert.equal(d.skewness,0);
  appr(cpt.Stats.wilson(5,10)[0],0.236593090512564); assert.equal(cpt.Stats.dist([200]).sd,null);
});

check('Time windows, preceding ISI and RMSSD preserve block and ordinal gaps',()=>{
  const rows=[ev('hit',true,250,{ordinal:0,activeOnsetMs:0,softwareOnset:1000}),
    ev('hit',true,280,{ordinal:1,activeOnsetMs:2000,softwareOnset:3000,onset:3000,responseWindowClosedAt:4100,precedingIsi:900,precedingPlannedIsi:1000}),
    ev('hit',true,400,{ordinal:3,activeOnsetMs:60000,softwareOnset:183000,onset:63000,responseWindowClosedAt:65250,precedingIsi:2000,precedingPlannedIsi:2000}),
    ev('hit',true,420,{ordinal:4,activeOnsetMs:62000,softwareOnset:185000,block:1,segment:2})];
  const m=cpt.computeMetrics(cCfg,rows,false);
  assert.equal(metric(m,'rt_rmssd').estimate,30); assert.equal(metric(m,'rt_rmssd').n,1);
  assert.equal(metric(m,'rt_median','fixed_60s','60').estimate,410);
  assert.equal(metric(m,'rt_median','preceding_planned_isi_ms','1000').estimate,280);
  assert.equal(metric(m,'rt_median','fixed_60s','60').window_end_s,120);
});
check('CPT ISI re-scores only conditional metrics using the shared half-open response window',()=>{
  const event=(ordinal,isi,window,rt,isGo=true)=>{
    const onset=(ordinal+1)*2500;
    return ev(rt===null?(isGo?'miss':'cr'):(isGo?'hit':'fa'),isGo,rt,{
      ordinal,onset,softwareOnset:onset,responseWindowClosedAt:onset+window,precedingIsi:isi,precedingPlannedIsi:isi
    });
  };
  const rows=[
    event(0,1000,1250,300),event(1,1000,1250,null),event(2,1000,1250,null,false),
    event(3,2000,2250,300),event(4,2000,2250,1500),event(5,2000,2250,1250,false)
  ];
  const m=cpt.computeMetrics(cCfg,rows,false);
  assert.equal(metric(m,'isi_common_response_window_ms').estimate,1250);
  assert.equal(metric(m,'rt_preceding_isi_slope').estimate,0);
  assert.equal(metric(m,'rt_preceding_isi_slope').status,'caution');
  for(const group of ['1000','2000']) {
    assert.equal(metric(m,'rt_median','preceding_planned_isi_ms',group).estimate,300);
    assert.equal(metric(m,'omission_rate','preceding_planned_isi_ms',group).estimate,.5);
    assert.equal(metric(m,'commission_rate','preceding_planned_isi_ms',group).estimate,0);
  }
  assert.equal(m.hits,3); assert.equal(m.fas,1); assert.equal(m.rtMean,700);
  assert.equal(rows[4].rt,1500);
  const narrow=cpt.computeMetrics(cCfg,[event(0,1000,90,null),event(1,2000,2250,350)],false);
  assert.equal(metric(narrow,'rt_preceding_isi_slope').reason,'isi_common_window_too_short');
  assert.equal(metric(narrow,'rt_median','preceding_planned_isi_ms','2000'),undefined);
});
check('CPT AX PBI zero denominator, d′context, and four AV cells',()=>{
  const rows=[ev('hit',true,220,{pairType:'AX'}),ev('cr',false,null,{pairType:'AY'}),ev('cr',false,null,{pairType:'BX'}),ev('cr',false,null,{pairType:'BY'})];
  const m=cpt.computeMetrics({...cCfg,paradigm:'cpt-ax'},rows,false);
  assert.equal(metric(m,'ax_pbi_error').estimate,null);
  appr(metric(m,'ax_d_prime_context').estimate,1.34897950039216);
  const av=cpt.computeMetrics({...cCfg,paradigm:'iva-av'},
    [ev('hit',true,350,{modality:'auditory',demand:'high-target',audioTiming:{mapping:'unavailable'}})],false);
  assert.equal(av.n,0); assert.equal(av.rtMean,null);
  assert.equal(av.metrics.filter(m=>m.metric_id==='target_n'&&m.condition_type==='modality_by_demand').length,4);
});

check('CPT seeded designs',()=>{
  for (const paradigm of ['cpt-x','cpt-ax','cpt-ip','iva-av']) {
    const cfg={...cCfg,paradigm,rate:paradigm==='iva-av'?84:20};
    const a=cpt.makeEvents(cfg,'test'), b=cpt.makeEvents(cfg,'test');
    assert.equal(JSON.stringify(a),JSON.stringify(b));
    assert.equal(a.length,paradigm==='cpt-ax'?40:20);
    if (paradigm==='cpt-ip') {
      assert.equal(a[0].isGo,false);
      assert.equal(a.filter(e=>e.isGo).length,4);
      assert.ok(a.slice(1).every((e,i)=>e.isGo===(e.stim===a[i].stim)));
    }
    if (paradigm==='cpt-ax') assert.ok(a.every((e,i)=>i%2?e.kind==='probe'&&e.pairType===a[i-1].pairType:e.kind==='cue'));
    if (paradigm==='iva-av') assert.ok(a.every(e=>e.isGo===(e.stim==='1')&&e.dur+e.isi===1540));
  }
});

check('Active time segments exclude breaks; planned halves kept after exclusion; windows are half open',()=>{
  const session={events:[]};
  cpt.Data.startActive(session,'test',1000);
  assert.equal(cpt.Data.activeTime(session,3000),2000);
  cpt.Data.stopActive(session,5000);
  assert.equal(cpt.Data.activeTime(session,6000),null);
  cpt.Data.startActive(session,'test',185000);
  assert.equal(cpt.Data.activeTime(session,187000),6000);
  cpt.Data.stopActive(session,188000);
  assert.deepEqual(session.events.map(e=>[e.phase,e.event_time_perf_ms,e.event_end_perf_ms]),[['test',1000,5000],['test',185000,188000]]);
  const rows=[0,2,3].map((ordinal,i)=>ev('hit',true,200+i*100,{
    ordinal,softwareOnset:[1000,183000,185000][i],activeOnsetMs:2000*i,segment:i===0?1:2
  }));
  const m=cpt.computeMetrics({...cCfg,trials:4},rows,false);
  assert.equal(metric(m,'target_n','half','first').estimate,1);
  assert.equal(metric(m,'target_n','half','second').estimate,2);
  appr(metric(m,'rt_time_slope').estimate,3000);
  const bins=cpt.computeMetrics(cCfg,[...[29999,30000,59999,60000].map((activeOnsetMs,ordinal)=>
    ev('hit',true,300,{ordinal,activeOnsetMs}))],false);
  assert.equal(metric(bins,'target_n','fixed_60s','0').estimate,3);
  assert.equal(metric(bins,'target_n','fixed_60s','60').estimate,1);
  assert.equal(metric(bins,'target_n','rolling_60s_step_30s','30').estimate,3);
  const legacy=cpt.computeMetrics(cCfg,[ev('hit',true,300,{ordinal:4,softwareOnset:4000})],false);
  assert.equal(metric(legacy,'rt_time_slope').estimate,null);
  assert.equal(metric(legacy,'target_n','half','first').estimate,1);
});
check('CPT early sensitivity ignores repeats and exclusive deadline, and allows a later eligible input',()=>{
  const rows=[
    ev('hit',true,99,{id:'a',onset:1000,responseWindowClosedAt:1800,early:true}),
    ev('fa',false,99,{id:'b',onset:2000,responseWindowClosedAt:2400,early:true}),
    ev('miss',true,null,{id:'c',onset:3000,responseWindowClosedAt:3400}),
    ev('cr',false,null,{id:'d',onset:4000,responseWindowClosedAt:4400})
  ];
  const inputs=[
    {trial_id:'a',event_time_perf_ms:1100,event_class:'duplicate'},
    {trial_id:'b',event_time_perf_ms:2400,event_class:'duplicate'},
    {trial_id:'b',event_time_perf_ms:2199,event_class:'duplicate',key_repeat:true}
  ];
  const m=cpt.computeMetrics(cCfg,rows,false,false,inputs);
  const sensitivity=id=>metric(m,id,'early_response_sensitivity','at_least_100_ms');
  assert.equal(m.hits,1); assert.equal(m.fas,1); assert.equal(rows[1].outcome,'fa');
  assert.equal(sensitivity('hit_rate').estimate,.5); assert.equal(sensitivity('commission_rate').estimate,0);
  assert.equal(sensitivity('target_n').estimate,2); assert.equal(sensitivity('early_rt_n').estimate,2);
  assert.equal(sensitivity('early_recovered_response_n').estimate,1);
});
check('CPT AV per-cell planned and eligible denominators and same-condition RMSSD',()=>{
  const cfg={...cCfg,paradigm:'iva-av'};
  const rows=[
    ev('hit',true,220,{ordinal:0,modality:'visual',demand:'high-target'}),
    ev('hit',true,280,{ordinal:1,modality:'auditory',demand:'high-target',audioTiming:{estimatedOnsetPerfMs:100}}),
    ev('hit',true,300,{ordinal:2,modality:'auditory',demand:'high-target',audioTiming:{estimatedOnsetPerfMs:200}}),
    ev('cr',false,null,{ordinal:3,modality:'auditory',demand:'high-target',state:'technical_invalid'})
  ];
  const m=cpt.computeMetrics(cfg,rows,false);
  const cell=id=>metric(m,id,'modality_by_demand','auditory/high-target');
  assert.equal(cell('target_n').estimate,2);
  assert.equal(cell('planned_nontarget_n').estimate,1);
  assert.equal(cell('nontarget_n').estimate,0);
  assert.equal(cell('d_prime').status,'not_applicable');
  assert.equal(cell('hit_rate').reason,'av_insufficient_sample_local');
  assert.equal(metric(m,'planned_nontarget_n','modality_by_demand_block','1/auditory/high-target').estimate,1);
  assert.equal(metric(m,'rt_rmssd').n,1); assert.equal(metric(m,'rt_rmssd').estimate,20);
});

check('CSV escapes formula prefixes and preserves numbers and CRLF',()=>{
  const esc=cpt.Data.escCSV;
  assert.equal(esc(' =SUM(1)'),"' =SUM(1)"); assert.equal(esc(-1),'-1');
  assert.equal(esc('a\r\n"b"'),'"a\r\n""b"""'); assert.equal(esc(Infinity),'');
});

check('AX context SDT reports constant responding as uninterpretable',()=>{
  const ax={...cCfg,paradigm:'cpt-ax'};
  const rows=[ev('miss',true,null,{pairType:'AX'}),ev('cr',false,null,{pairType:'BX'})];
  const record=metric(cpt.computeMetrics(ax,rows,false),'ax_d_prime_context');
  assert.equal(record.status,'invalid');
  assert.equal(record.reason,'constant_response_pattern');
  assert.ok(Number.isFinite(record.estimate));
});
if (process.argv[2]) check('Frozen HTML: CSV header and protocol behavior match supplied baseline',()=>{
  const baseline=load(process.argv[2],'');
  const shape="Object.assign(module.exports,{csvShape:Csv.build(CPT_LEGACY_HEADER,{protocol:'test-v1'},[{record_type:'trial'}])});";
  assert.equal(load(path.join(root,'CPT_revised.html'),shape).csvShape,load(process.argv[2],shape).csvShape);

  const audio='Object.assign(module.exports,{embedded:IVA_AUDIO_B64});';
  assert.equal(JSON.stringify(load(path.join(root,'CPT_revised.html'),audio).embedded),JSON.stringify(load(process.argv[2],audio).embedded));
  for(const paradigm of ['cpt-x','cpt-ax','cpt-ip','iva-av']) for (const phase of ['practice','test']) {
    for (const preset of ['custom','visual-letter-360']) {
      const cfg={...cCfg,paradigm,preset,trials:120,blockSize:60};
      assert.equal(JSON.stringify(cpt.makeEvents(cfg,phase)),JSON.stringify(baseline.makeEvents(cfg,phase)));
    }
  }
});

console.log(passed+' assertion groups passed');
