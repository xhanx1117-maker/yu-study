import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppUpdater} from '../src/app-update.js';

const build='a1234567890abcde';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(options={}){
  const container=new EventTarget(),reg={update:async()=>{}},states=[];
  let reloads=0;
  container.getRegistration=async()=>reg;
  const updater=createAppUpdater({
    container,currentBuild:()=>build,readRelease:async()=>({version:'1.2.3',build}),online:()=>true,
    confirmRestart:()=>true,reload:()=>reloads++,show:s=>states.push(s),...options
  });
  return {updater,container,reg,states,get reloads(){return reloads}};
}
test('check feedback is synchronous; double taps share one operation and neither button stays locked',async()=>{
  let finish,requests=0;
  const {updater}=fixture({readRelease(){requests++;return new Promise(resolve=>{finish=resolve})}});
  const checking=updater.run('check');
  assert.equal(updater.status.kind,'checking');assert.equal(updater.status.busy,true);
  await updater.run('apply');await tick();assert.equal(requests,1);
  finish({version:'1.2.3',build});await checking;
  assert.equal(updater.status.kind,'current');assert.equal(updater.status.busy,false);
});
test('apply without an update verifies the network; a newer server shell is never reported as installed',async()=>{
  for(const [serverBuild,state] of [[build,'current'],['new','pending']]){
    const f=fixture({readRelease:async()=>({version:'2.0.0',build:serverBuild}),confirmRestart:()=>assert.fail()});
    await f.updater.run('apply');assert.equal(f.updater.status.kind,state);assert.equal(f.reloads,0);
  }
});
test('offline, network failure, HTTP failure and unsupported registration remain distinguishable',async()=>{
  for(const [settings,state] of [
    [{online:()=>false,readRelease:()=>assert.fail()},'offline'],
    [{readRelease:async()=>{throw new DOMException('연결을 확인하세요.','NetworkError')}},'network-error'],
    [{readRelease:async()=>{throw Error('HTTP 503')}},'check-error'],
    [{container:null},'check-error']
  ]){
    const f=fixture(settings);await f.updater.run('check');assert.equal(f.updater.status.kind,state);
    assert.equal(f.updater.status.busy,false);assert.equal(f.reloads,0);
  }
});
test('reopening a stale document requires its active controller to confirm the deployed build',async()=>{
  const f=fixture({currentBuild:()=>'old-document'}),worker=new EventTarget();
  worker.postMessage=(message,[port])=>{assert.equal(message.type,'SHELL_BUILD');port.postMessage({build})};
  f.container.controller=worker;f.reg.active=worker;
  await f.updater.run('check');assert.equal(f.updater.status.kind,'ready');assert.equal(f.reloads,0);
  await f.updater.run('apply');assert.equal(f.reloads,1);
});
test('stalled checks and first registration have a bounded retry, and a late response cannot change the UI',async()=>{
  let finish;
  const f=fixture({checkTimeout:15,readRelease:()=>new Promise(resolve=>{finish=resolve})});
  await f.updater.run('check');assert.match(f.updater.status.message,/시간이 초과/);
  finish({version:'late',build});await tick();assert.equal(f.updater.status.kind,'check-error');
  f.container.getRegistration=async()=>null;f.container.ready=new Promise(()=>{});
  await f.updater.run('apply');assert.equal(f.updater.status.busy,false);assert.equal(f.reloads,0);
});
test('a stalled first check gets one independent retry and late callbacks stay ignored',async()=>{
  let first,calls=0;
  const f=fixture({checkTimeout:24,readRelease:async signal=>{
    if(++calls===1){first=signal;return new Promise(()=>{})}
    assert.ok(first.aborted);assert.ok(!signal.aborted);
    return {version:'1.2.3',build};
  }});
  await f.updater.run('check');
  assert.equal(calls,2);assert.equal(f.updater.status.kind,'current');
  assert.equal(f.reloads,0);assert.equal(f.updater.status.busy,false);
  assert.ok(f.states.some(s=>s.busy&&s.message.includes('한 번 더')));
});
test('stalled retry is bounded, never repeated when offline or during activation',async()=>{
  for(const offline of [true,false]){
    let calls=0;
    const f=fixture({checkTimeout:24,online:()=>!offline||calls===0,readRelease(){
      calls++;return new Promise(()=>{});
    }});
    await f.updater.run('apply');
    assert.equal(calls,offline?1:2);assert.equal(f.updater.status.kind,offline?'offline':'check-error');
    assert.equal(f.reloads,0);assert.equal(f.updater.status.busy,false);
  }
});
test('an installing worker must finish before ready, and a redundant or stalled worker can be retried',async()=>{
  for(const final of ['installed','redundant','stalled']){
    const f=fixture({installTimeout:40}),worker=new EventTarget();
    worker.state='installing';f.reg.installing=worker;
    const operation=f.updater.run('check');await tick();
    assert.equal(f.updater.status.kind,'installing');
    if(final!=='stalled'){
      worker.state=final;if(final==='installed')f.reg.waiting=worker;
      worker.dispatchEvent(new Event('statechange'));
    }
    await operation;assert.equal(f.updater.status.kind,final==='installed'?'ready':'check-error');
    assert.equal(f.updater.status.busy,false);
  }
});
test('a cached waiting update works offline; only the new controller may trigger reload',async()=>{
  const f=fixture({online:()=>false,readRelease:()=>assert.fail()});
  const worker=new EventTarget();f.reg.waiting=worker;worker.state='installed';
  worker.postMessage=(message,[port])=>{assert.deepEqual(message,{type:'APPLY_UPDATE'});port.postMessage({applied:true})};
  const applying=f.updater.run('apply');await tick();assert.equal(f.updater.status.kind,'applying');
  worker.state='activated';worker.dispatchEvent(new Event('statechange'));await tick();assert.equal(f.reloads,0);
  f.container.controller=worker;f.container.dispatchEvent(new Event('controllerchange'));
  await applying;assert.equal(f.reloads,1);
});
test('cancellation, another open window and no activation acknowledgement keep the loaded document intact',async()=>{
  for(const cause of ['cancel','other-window','timeout']){
    const f=fixture({confirmRestart:()=>cause!=='cancel',applyTimeout:30}),worker=new EventTarget();
    f.reg.waiting=worker;worker.state='installed';
    worker.postMessage=(message,[port])=>{if(cause==='other-window')port.postMessage({applied:false})};
    await f.updater.run('apply');assert.equal(f.reloads,0);assert.equal(f.updater.status.busy,false);
    assert.equal(f.updater.status.kind,cause==='cancel'?'ready':'apply-error');
    if(cause!=='cancel')assert.match(f.updater.status.message,/다른 Yu: study 창/);
  }
});
