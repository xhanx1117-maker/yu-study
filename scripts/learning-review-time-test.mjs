// Only an explicit result can link a measured row. No slow-answer classification.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {testServer} from './test-server.mjs';

const engine=process.env.YU_ENGINE==='webkit'?'webkit':'chromium';
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await createRequire(import.meta.url)('playwright')[engine].launch({executablePath:process.env.YU_BROWSER});
  const p=await browser.newPage({locale:'ko-KR'});
  await p.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const result=await p.evaluate(async()=>{
    const {paceBreakdown}=await import('/proof-src/analysis-controls.js');
    const marks=[{seconds:12},{seconds:140},{quality:'estimate'},{quality:'low'},{assisted:true},
      {choice:0},{seconds:2},{seconds:601},{choice:3},{},{},{}];
    const items=Object.fromEntries(marks.map((v,i)=>[i+1,{seconds:90,quality:'focus',choice:2,doubt:false,...v}]));
    const pace={v:1,items,seconds:Object.values(items).reduce((sum,v)=>sum+v.seconds,0)};
    const details=Object.fromEntries(marks.map((_,i)=>[i+1,{choice:2}]));
    const grade={confirmed:true,total:marks.length,id:'a',revision:'one',pace,wrong:[],answerExposure:{10:'key',11:'reader'}};
    const sheet={refs:marks.map((_,i)=>({number:marks.length-i})),topicPicks:{
      attempt:'a',rows:marks.map((_,i)=>({choice:2,manual:i===11}))}};
    const paper={...grade,details};
    const buttons=options=>{
      const el=document.createElement('div');
      el.innerHTML=paceBreakdown(pace,options);
      return [...el.querySelectorAll('button')].map(b=>+b.dataset.paceRead);
    };
    const saved=JSON.stringify({sheet,paper});
    return {original:buttons({result:paper}),settings:buttons({sheet}),draft:buttons({result:{...paper,confirmed:false}}),
      old:buttons({result:{...paper,revision:undefined}}),topic:buttons({sheet,result:grade}),
      other:buttons({sheet,result:{...grade,id:'b'}}),mixed:buttons({sheet:{...sheet,numbering:'subjects-3-v1'},result:grade}),
      board:buttons({sheet,result:{...grade,boardPicks:{2:{choice:2},1:{choice:4}}}}),
      unchanged:saved===JSON.stringify({sheet,paper})};
  });
  assert.deepEqual(result,{original:[1,2,12],settings:[],draft:[],old:[],topic:[1,2],other:[],mixed:[],board:[2],unchanged:true});
  console.log(engine,'passed measured links, exact picks, snapshots, exposure and timing exclusions');
}finally{
  await browser?.close();server.close();
}
