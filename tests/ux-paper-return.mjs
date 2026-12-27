import test from 'node:test';
import assert from 'node:assert/strict';
import {paperReturn} from '../src/paper-return.js';

function fixture(){
  let page=3;
  const view={clientWidth:640,scrollLeft:28,scrollTop:512,isConnected:true};
  const viewport={scrollX:0,scrollY:130,calls:[],scrollTo(value){this.calls.push(value)}};
  const signal={aborted:false};
  const restore=paperReturn(view,()=>page,signal,viewport);
  function shift(){view.scrollLeft=0;view.scrollTop=0;viewport.scrollY=0}
  return {view,viewport,signal,restore,shift,turn:()=>page++};
}

test('restore the same paper and the outer reader on direct dismissal',()=>{
  for(const [action,recommended] of [['paper',true],['paper',false],['close',false]]){
    const {view,viewport,restore,shift}=fixture();
    shift();restore(action,recommended);
    assert.deepEqual([view.scrollLeft,view.scrollTop],[28,512]);
    assert.deepEqual(viewport.calls,[{left:0,top:130,behavior:'instant'}]);
  }
});
test('scale the reading line with split view and leave unchanged positions alone',()=>{
  const {view,viewport,restore}=fixture();
  restore('paper');
  assert.deepEqual(viewport.calls,[]);
  view.clientWidth=400;
  restore('paper');
  assert.deepEqual([view.scrollLeft,view.scrollTop],[17.5,320]);
});
test('ignore another destination, detached reader, changed page and cancelled lifetime',()=>{
  for(const [action,recommended] of [['close',true],['library'],['omissions'],['review'],['explain']]){
    const {view,viewport,restore,shift}=fixture();
    shift();restore(action,recommended);
    assert.deepEqual([view.scrollTop,viewport.calls.length],[0,0]);
  }
  for(const change of [f=>f.turn(),f=>f.signal.aborted=true,f=>f.view.isConnected=false,f=>f.view.clientWidth=0]){
    const f=fixture();
    f.shift();change(f);f.restore('paper');
    assert.deepEqual([f.view.scrollLeft,f.view.scrollTop,f.viewport.calls.length],[0,0,0]);
  }
});
