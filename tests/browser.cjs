const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
const {chromium,firefox}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(__dirname,'..');
const save=process.env.SAMPLE_DIR;
const cpt='CPT_revised.html';
let passed=0;
function pass(text){passed++; console.log('PASS '+text);}
// Full sessions drive each 16 ms frame without a real timer delay per frame.
async function installProtocolClock(page) {
  await page.addInitScript(()=>{
    let now=1000, nextId=0, resume;
    const timers=new Map(), channel=new MessageChannel();
    channel.port1.onmessage=()=>resume();
    const flush=()=>new Promise(resolve=>{resume=resolve;channel.port2.postMessage(null);});
    const schedule=(callback,at)=>{
      const id=++nextId;
      timers.set(id,{at,callback});
      return id;
    };
    Object.defineProperty(performance,'now',{value:()=>now});
    window.requestAnimationFrame=fn=>schedule(()=>fn(now),now+16-now%16);
    window.cancelAnimationFrame=id=>timers.delete(id);
    window.setTimeout=(fn,delay=0,...args)=>schedule(()=>fn(...args),now+Math.max(0,Number(delay)||0));
    window.clearTimeout=id=>timers.delete(id);
    window.advanceProtocolClock=async (ms,skip=false)=>{
      const limit=now+ms;
      if (skip) for (const timer of timers.values()) timer.at=Math.max(limit,timer.at);
      while (true) {
        let firstId=null, first=null;
        for (const [id,timer] of timers) {
          if (timer.at<=limit && (!first||timer.at<first.at)) { firstId=id; first=timer; }
        }
        if (!first) break;
        timers.delete(firstId);
        now=first.at;
        first.callback();
        await flush();
      }
      now=limit;
    };
  });
}
async function pageFor(browser,file,viewport={width:1200,height:800},fullProtocol=false) {
  const context=await browser.newContext({viewport,offline:true,acceptDownloads:true});
  const page=await context.newPage(), errors=[], network=[];
  page.on('pageerror',err=>errors.push(String(err)));
  const localFile=browser.browserType().name()==='firefox';
  const url=localFile?pathToFileURL(path.join(root,file)).href:'https://experiment.invalid/'+file;
  if (!localFile) await page.route(url,route=>route.fulfill({path:path.join(root,file),contentType:'text/html; charset=utf-8'}));
  page.on('request',req=>{if (req.url()!==url && /^https?:/.test(req.url())) network.push(req.url());});
  page.on('dialog',d=>d.accept());
  if (fullProtocol) await installProtocolClock(page);
  else {
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now()+4000));
  }
  await page.goto(url);
  if (!fullProtocol) await page.evaluate(() => {
    // Browser automation input timestamps need the same origin as the installed virtual clock.
    Object.defineProperty(Event.prototype,'timeStamp',{configurable:true,get(){return performance.now();}});
  });
  return {page,context,finish:async()=>{assert.deepEqual(errors,[]); assert.deepEqual(network,[]);await context.close();}};
}
async function download(page,id,name) {
  const future=page.waitForEvent('download');
  await page.locator(id).click();
  const file=await future;
  const filename=await file.path();
  if (save) await file.saveAs(path.join(save,name));
  const text=await fs.readFile(filename,'utf8');
  assert.ok(text.startsWith('\uFEFFrecord_type,'));
  assert.ok(text.includes(',metric_id,'));
  assert.ok(!text.includes('NaN'));
  return text;
}
async function defaultCheck(browser,which) {
  const {page,finish}=await pageFor(browser,cpt);
  const value=await page.evaluate(()=>readCfg());
  const expected=
    Object.fromEntries(Object.entries({paradigm:'cpt-x',rule:'nogo',targetChar:'X',cueChar:'A',dur:250,isi:1000,isiMax:4000,isiVar:'tiers',trials:360,blockSize:60,rate:10,practiceTrials:10,
      csi:500,audioDur:500,soa:1540,seed:'',pAX:40,pAY:10,pBX:10,pBY:40}).filter(([k])=>k in value));
  for(const [k,v] of Object.entries(expected)) assert.equal(value[k],v,k);
  await finish(); pass(which+' default settings '+cpt);
}
async function runCpt(browser,which,mobile=false) {
  const {page,finish}=await pageFor(browser,cpt,mobile?{width:360,height:700}:undefined);
  if (mobile) await page.emulateMedia({forcedColors:'active'});
  await page.locator('#licenseClose').click();
  await page.evaluate(()=>{
    for (const [id,value] of Object.entries({fTrials:20,fBlock:10,fPractice:4,fDur:80,fIsi:260,fRate:40,fIsiVar:'fixed',fSeed:'browser-fixture'}))
      document.getElementById(id).value=value;
    document.querySelector('#setupForm').requestSubmit();
  });
  await page.locator('#btnStartPractice').click();
  await page.clock.runFor(1800);
  await page.locator('#btnOvContinue').click();
  for(let j=0;j<20;j++) {
    await page.clock.runFor(210);
    if(j%4!==0) {
      if(j%5===0) await page.locator('#runStage').dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,button:0});
      else await page.keyboard.press('Space');
      await page.locator('#runStage').dispatchEvent('pointerdown',{pointerType:'mouse',isPrimary:true,button:0});
    }
    await page.clock.runFor(140);
    if(j===9) await page.locator('#btnOvContinue').click();
  }
  await page.clock.runFor(650);
  await page.locator('#view-report.active').waitFor({state:'visible'});
  const summary=await page.evaluate(()=>({n:runner.sessionSummary.n,practice:runner.history.length,status:runner.sessionSummary.quality,
    class:runner.acquisition.inputs.map(e=>e.event_class)}));
  assert.equal(summary.n,20);assert.equal(summary.practice,4);
  assert.deepEqual(summary.status.issues,[]); assert.ok(summary.class.includes('duplicate'));
  assert.equal(await page.locator('.research-core tbody tr').count(),6);
  await page.locator('.research-heading select').selectOption('en');
  assert.equal(await page.locator('.research-heading h2').textContent(),'Results report');
  assert.equal(await page.locator('.research-notice').textContent(),'For research use only. Not clinically validated for standalone diagnosis.');
  await page.locator('.research-heading select').selectOption('zh');
  await page.locator('.research-audit.research-trials summary').click();
  assert.equal(await page.locator('#reportTrialRows tr').count(),24);
  const csv=await download(page,'#btnCsv','CPT_'+which+(mobile?'_mobile':'')+'.csv');
  assert.ok(csv.includes('input_event'));
  if (which==='Chromium'&&!mobile) {
    const pdf=await page.pdf({preferCSSPageSize:true,path:process.env.PDF_DIR&&path.join(process.env.PDF_DIR,'CPT_print.pdf')});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  } else {
    await page.emulateMedia({media:'print'});
    assert.equal(await page.locator('.research-heading select').isVisible(),false);
    await page.emulateMedia({media:'screen'});
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth+1);
  assert.equal(overflow,false);
  await page.locator('#btnAgain').click();
  await page.locator('#view-setup.active').waitFor({state:'visible'});
  await finish();pass(which+' CPT practice → blocks → report → CSV → print → restart '+(mobile?'360px':'1200px'));
}
async function edges(browser){
  const {page,finish}=await pageFor(browser,cpt);
  const c=await page.evaluate(()=>{
    runner=new Runner({...readCfg(),trials:20,dur:100,isi:300,isiVar:'fixed'},{subject:'P01',date:'2026-12-02'});
    runner.start('test');
    const ev=runner.events[0]; runner.doShow({off:0,ev},performance.now());
    const negative=runner.handleResponse('space',ev.onset-1);
    const early=runner.handleResponse('space',ev.onset+70);
    const duplicate=runner.handleResponse('space',ev.onset+110);
    window.dispatchEvent(new Event('blur'));
    const paused=runner.paused;
    runner.finish(true);
    return {negative,early,duplicate,paused,state:ev.state,next:runner.events[1].state,n:runner.sessionSummary.n};
  });
  assert.deepEqual(c,{negative:'negative_rt',early:'early_rt',duplicate:'duplicate',paused:true,state:'interrupted',next:'not_presented',n:0});
  await finish();pass('Chromium CPT negative/early/repeated input, blur, pause and early termination');
  const guard=await pageFor(browser,cpt);
  const audit=await guard.page.evaluate(()=>{
    runner=new Runner({...readCfg(),trials:20},{subject:'P01',date:'2026-12-02'}); runner.start('test');
    const ev=runner.events[0]; runner.doShow({off:0,ev},performance.now());
    let visible=false;
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>!visible});
    document.dispatchEvent(new Event('visibilitychange'));
    const onHide=runner.paused&&ev.state==='interrupted';
    visible=true; const segment=runner.segment; runner.resume();
    const resumed=!runner.paused&&runner.segment===segment+1;
    let full=document.documentElement;
    Object.defineProperty(document,'fullscreenElement',{configurable:true,get:()=>full});
    document.dispatchEvent(new Event('fullscreenchange'));
    full=null; document.dispatchEvent(new Event('fullscreenchange'));
    const reasons=runner.acquisition.events.filter(e=>e.event_type!=='active_clock_segment').map(e=>e.event_reason);
    return {onHide,resumed,fullPause:runner.paused,reasons};
  });
  assert.deepEqual(audit,{onHide:true,resumed:true,fullPause:true,reasons:['visibility','pause','enter','exit','fullscreen_exit']});
  await guard.finish();pass('Chromium CPT injected visibility, recovery and fullscreen exit events');
}
async function acquisitionRegressions(browser,which) {
  const c=await pageFor(browser,cpt);
  const results=await c.page.evaluate(async()=>{
    const t=1000; let handled=t;
    Object.defineProperty(performance,'now',{value:()=>handled});
    runner=new Runner({...readCfg(),paradigm:'iva-av',trials:2},{subject:'REVIEW',date:'audit'});
    runner.phase='test'; runner.segment=1;
    const prev={kind:'probe',isGo:true,phase:'test',id:'previous',state:'presented',onset:t-300,
      softwareOnset:t-300,offset:t-200,block:0,segment:1,responded:false};
    const next={kind:'probe',isGo:false,phase:'test',id:'next',state:'planned',stim:'2',modality:'auditory',block:0,previous:prev};
    runner.events=[prev,next]; runner.openWin=prev;
    playIvaAudio=()=>({estimatedOnsetPerfMs:t+40,audioDurationMs:877,mapping:'synthetic'});
    runner.doShow({off:0,ev:next},t);
    const record=(value)=>runner.recordResponse({timeStamp:value,type:'keydown',code:'Space'},'space');
    handled=t+100;
    const gap=record(t+10), reordered=record(t-5), duplicate=record(t+20), boundary=record(t+40);
    const allocation={gap,reordered,duplicate,boundary,previous:prev.outcome,previousRT:prev.rt,current:next.outcome,
      log:runner.acquisition.inputs.map(e=>[e.trial_id,e.event_class])};

    runner=new Runner({...readCfg(),paradigm:'cpt-ip',trials:3},{subject:'REVIEW',date:'audit'});
    runner.phase='test'; runner.segment=2;
    const interrupted={kind:'probe',stim:'1234',id:'interrupted',phase:'test',state:'interrupted',interrupted:true,
      softwareOnset:t-350,offset:t-349,segment:1,block:0};
    const match={kind:'probe',stim:'1234',id:'match',phase:'test',state:'planned',isGo:true,block:1,previous:interrupted};
    runner.events=[interrupted,match]; runner.doShow({off:0,ev:match},t);
    match.offset=t+100; runner.finalize(match,t+600); runner.openWin=null;
    const recovery={kind:'probe',stim:'1234',id:'recovery',phase:'test',state:'planned',isGo:true,block:1,previous:match};
    runner.events.push(recovery); runner.doShow({off:1000,ev:recovery},t);
    recovery.offset=t+100; runner.finalize(recovery,t+600);
    const ip={invalid:match.state,reason:match.technicalReason,recovery:recovery.state,
      targetN:computeMetrics({paradigm:'cpt-ip'},runner.events,false).nGo};

    document.getElementById('fParadigm').value='iva-av';
    showView('instruct');
    const gates=[];
    decodeIvaAudio=()=>new Promise((resolve,reject)=>gates.push({resolve,reject}));
    const start=Runner.prototype.start;
    let startups=0;
    Runner.prototype.start=function(...args) { startups++; return start.apply(this,args); };
    const practice=document.getElementById('btnStartPractice');
    const skip=document.getElementById('btnSkipPractice');
    practice.click(); skip.click();
    const held=practice.disabled && skip.disabled;
    gates[0].reject(new Error('Injected decode failure'));
    await Promise.resolve(); await Promise.resolve();
    const released=!practice.disabled && !skip.disabled;
    practice.click(); skip.click();
    for (const gate of gates.slice(1)) gate.resolve(true);
    await Promise.resolve(); await Promise.resolve();
    const startup={decodeCalls:gates.length,startups,held,released,phase:runner.phase};
    return {allocation,ip,startup};
  });
  assert.deepEqual(results.allocation,{gap:'accepted',reordered:'accepted',duplicate:'duplicate',boundary:'early_rt',
    previous:'hit',previousRT:295,current:'fa',
    log:[['previous','superseded_by_earlier_response'],['previous','accepted'],['previous','duplicate'],['next','early_rt']]});
  assert.deepEqual(results.ip,{invalid:'technical_invalid',reason:'previous_stimulus_unavailable',recovery:'completed',targetN:1});
  assert.deepEqual(results.startup,{decodeCalls:2,startups:1,held:true,released:true,phase:'practice'});
  await c.finish();
  pass(which+' CPT timestamp-based response ownership, IP exclusions and single-run startup');
}
async function roundTwoBoundaries(browser,which) {
  const c=await pageFor(browser,cpt);
  const result=await c.page.evaluate(()=>{
    let now=1000;
    Object.defineProperty(performance,'now',{value:()=>now});
    const runAudioAdapter=playIvaAudio;
    function pair({start=1500,nextModality='visual',mapped=true,priorClosed=false,planned=1540}={}) {
      const run=new Runner({...readCfg(),paradigm:'iva-av',trials:2},{subject:'AUDIT'});
      run.phase='test';run.segment=1;
      now=1000;
      const a={kind:'probe',phase:'test',id:'a',ordinal:0,modality:'auditory',isGo:true,stim:'1',block:0,soaMs:planned};
      const b={kind:'probe',phase:'test',id:'b',ordinal:1,modality:nextModality,isGo:true,stim:'2',block:0,soaMs:1540,previous:a};
      run.events=[a,b];
      playIvaAudio=d=>({estimatedOnsetPerfMs:d==='1'?1020:mapped?now+50:null,audioDurationMs:900,mapping:d==='1'||mapped?'test':'unavailable'});
      run.doShow({ev:a,off:0},now);
      a.offset=1200;
      if (priorClosed) { run.finalize(a,1400); run.openWin=null; }
      now=start;
      run.doShow({ev:b,off:planned},now);
      const inputTime=now+150;
      now=inputTime;
      const input=run.recordResponse({timeStamp:inputTime,type:'keydown',code:'Space'},'space');
      b.offset=now+200; run.finalize(b,now+600);
      return {input,eligible:computeMetrics(run.cfg,run.events,false).n,
        trials:[a,b].map(x=>[x.state,x.technicalReason??null,x.outcome]),
        events:run.acquisition.events.map(e=>e.event_type)};
    }
    const matrix={
      compressed:pair(),
      completed:pair({priorClosed:true}),
      adjacent:pair({start:1920}),
      plannedOnly:pair({start:2050,planned:700}),
      audioToAudioNoOverlap:pair({start:1890,nextModality:'auditory'}),
      audioToAudioOverlap:pair({start:1850,nextModality:'auditory'}),
      unmapped:pair({start:2450,nextModality:'auditory',mapped:false})
    };
    // Exercise the actual adapter with controllable output-clock snapshots.
    const realPlay=runAudioAdapter;
    function mapping(timestamp) {
      let played=false;
      actx={state:'running',currentTime:1,destination:null,getOutputTimestamp:timestamp,
        createBufferSource:()=>({connect(){},start(){played=true;}})};
      ivaAudioBuffers={one:{duration:.9}};
      now=1000;
      const a=realPlay('1');
      return [played,a.mapping,a.estimatedOnsetPerfMs];
    }
    const pausedRun=new Runner({...readCfg(),trials:20},{subject:'CLOCK'});
    now=1000; pausedRun.start('test');
    pausedRun.doShow({ev:pausedRun.events[0],off:0},now);
    now=1800; pausedRun.pause('manual_pause');
    now=91800; pausedRun.resume();
    now=92000; pausedRun.doShow({ev:pausedRun.events[1],off:1250},now);
    const pause=[pausedRun.events[0].state,pausedRun.events[1].activeOnsetMs];
    return {matrix,pause,adapter:[
      mapping(()=>({performanceTime:990,contextTime:.99})),
      mapping(()=>({performanceTime:600,contextTime:.6})),
      mapping(()=>({performanceTime:Infinity,contextTime:1})),
      mapping(()=>({performanceTime:1050,contextTime:1})),
      mapping(()=>{throw new Error('timestamp unavailable');})
    ]};
  });
  assert.deepEqual(result.matrix.compressed.trials.map(x=>x[1]),['audio_slot_overlap','preceding_audio_overlap']);
  assert.equal(result.matrix.compressed.eligible,0);
  assert.deepEqual(result.pause,['interrupted',1000]);
  assert.equal(result.matrix.completed.trials[0][0],'technical_invalid');
  assert.equal(result.matrix.adjacent.eligible,2);
  assert.deepEqual(result.matrix.plannedOnly.events,['audio_slot_risk']);
  assert.equal(result.matrix.plannedOnly.eligible,2);
  assert.equal(result.matrix.audioToAudioNoOverlap.eligible,2);
  assert.equal(result.matrix.audioToAudioOverlap.eligible,0);
  assert.deepEqual(result.matrix.unmapped.trials,[
    ['technical_invalid','following_audio_onset_unmapped','miss'],['technical_invalid','audio_onset_unmapped','technical_invalid']
  ]);
  assert.equal(result.matrix.unmapped.input,'audio_response_unscored');
  assert.equal(result.matrix.unmapped.eligible,0);
  assert.equal(result.adapter[0][0],true); assert.equal(result.adapter[0][1],'AudioContext.getOutputTimestamp');
  assert.ok(Math.abs(result.adapter[0][2]-1015)<1e-8);
  for (const snapshot of result.adapter.slice(1)) assert.deepEqual(snapshot,[true,'unavailable',null]);
  await c.finish(); pass(which+' CPT mapped overlap, exact touching, invalidated completed records and unmapped audio');
}

async function fullDefault(browser,which,task) {
  const {page,finish}=await pageFor(browser,cpt,undefined,true);
  await page.locator('#licenseClose').click();
  if (task==='AV') await page.locator('#fPreset').selectOption('visual-auditory-500');
  if (task==='AX'||task==='IP') await page.locator('#fParadigm').selectOption('cpt-'+task.toLowerCase());
  await page.evaluate(()=>{
    decodeIvaAudio=async()=>true;
    playIvaAudio=d=>({
      estimatedOnsetPerfMs:performance.now()+20,mapping:'test_fixture',audioDurationMs:d==='1'?944.354:876.961
    });
    const make=Data.session;
    Data.session=(...args)=>({...make(...args),seed:'round-two-cpt'});
    const show=Runner.prototype.doShow;
    Runner.prototype.doShow=function(a,now) {
      show.call(this,a,now);
      const trial=a.ev;
      if (this.openWin!==trial || (trial.isGo?trial.ordinal%17===0:trial.ordinal%7!==0)) return;
      const response=()=>this.recordResponse({timeStamp:performance.now(),type:'keydown',code:'Space'},'space');
      if (trial.ordinal%3===0) setTimeout(response,75);
      if (trial.ordinal%6!==3) setTimeout(response,270+trial.ordinal%5*23);
    };
  });
  await page.locator('#setupForm').evaluate(e=>e.requestSubmit());
  await page.locator('#btnStartPractice').click();
  const config=await page.evaluate(()=>({formal:runner.cfg.trials,practice:runner.cfg.practiceTrials,
    blocks:Math.ceil(runner.cfg.trials/runner.cfg.blockSize)}));
  assert.equal(config.formal,{CPT:360,AV:500,AX:360,IP:360}[task]);
  assert.equal(config.practice,{CPT:10,AV:32,AX:10,IP:10}[task]);
  let breaks=0;
  for (let j=0;j<140;j++) {
    const state=await page.evaluate(()=>({report:document.getElementById('view-report').classList.contains('active'),
      overlay:!document.getElementById('runOverlay').hidden}));
    if (state.report) break;
    if (state.overlay) {
      if (breaks===1) await page.evaluate(()=>advanceProtocolClock(180000,true));
      breaks++;
      await page.locator('#btnOvContinue').click();
    }
    await page.evaluate(()=>advanceProtocolClock(16000));
  }
  assert.equal(breaks,config.blocks);
  const records=await page.evaluate(()=>{
    const report=runner.sessionSummary;
    const all=[...runner.history,...runner.events];
    const session=runner.acquisition;
    const active=session.events.filter(e=>e.event_type==='active_clock_segment'&&e.phase==='test');
    const [first,second]=active;
    const formal=all.filter(e=>e.phase==='test'&&e.kind!=='extra');
    return {formal:formal.length,practice:all.filter(e=>e.phase==='practice'&&e.kind!=='extra').length,
      counted:report.quality.records.completed,status:report.quality.technicalStatus,
      active:active.length,
      omittedBreak:second.event_time_perf_ms-first.event_end_perf_ms,
      inputs:session.inputs.length};
  });
  const multiplier=task==='AX'?2:1;
  assert.equal(records.formal,config.formal*multiplier); assert.equal(records.counted,records.formal);
  assert.equal(records.practice,config.practice*multiplier); assert.equal(records.status,'completed');
  assert.equal(records.active,config.blocks); assert.ok(records.omittedBreak>=180000); assert.ok(records.inputs>0);
  await download(page,'#btnCsv',task+'_default_'+which+'.csv');
  await finish(); pass(which+' '+task+' full default: '+config.practice+' practice, '+config.formal+' formal, '+config.blocks+' blocks, 180 s break');
}

async function thirdRound(browser,which) {
  const {page,finish}=await pageFor(browser,cpt);
  const playback=await page.evaluate(async()=>{
    const played=[], cancelled=[];
    window.qaPreview=played;
    decodeIvaAudio=async()=>true;
    playIvaAudio=d=>{played.push(d);return {cancel:()=>cancelled.push(d)};};
    Runner.prototype.start=function(phase){this.phase=phase; showView('run');};
    document.getElementById('fParadigm').value='iva-av';
    showView('instruct');
    document.getElementById('btnIvaAudioTest').click();
    await Promise.resolve(); await Promise.resolve();
    document.getElementById('btnSkipPractice').click();
    await Promise.resolve(); await Promise.resolve();
    return {played,cancelled};
  });
  await page.clock.runFor(1700);
  assert.deepEqual(playback,{played:['1'],cancelled:['1']});
  assert.deepEqual(await page.evaluate(()=>window.qaPreview),['1']);
  const result=await page.evaluate(()=>{
    runner.finish(true); runner.finish(true);
    return {interruptions:runner.acquisition.events.filter(e=>e.event_type==='interruption').length,
      state:runner.sessionSummary.quality.technicalStatus};
  });
  assert.deepEqual(result,{interruptions:1,state:'invalid'});
  await finish();
  pass(which+' CPT cancels sound preview before startup and finalizes duplicate abort once');
}
(async()=>{
  for (const which of process.argv.slice(2).length?process.argv.slice(2):['Chromium','Firefox']) {
    const browser=which==='Chromium'?await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']}):await firefox.launch();
    try{
      await defaultCheck(browser,which);
      await runCpt(browser,which,which==='Firefox');
      await acquisitionRegressions(browser,which);
      await roundTwoBoundaries(browser,which);
      await thirdRound(browser,which);
      for (const task of ['CPT','AV','AX','IP']) await fullDefault(browser,which,task);
      if(which==='Chromium') { await runCpt(browser,which,true); await edges(browser); }
    } finally {await browser.close();}
  }
  console.log(passed+' browser checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
