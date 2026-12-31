import test from 'node:test';
import assert from 'node:assert/strict';
import {pointProgress,contrastSuggestion} from '../src/training-evidence.js';

const stamp=d=>'2026-12-'+d+'T09:00:00+09:00';
const first={source:'S',subject:'국어',attempt:'0',time:stamp(21),edition:'a',keyRevision:'v1',year:2023,
  verified:true,conflict:false,firstFinal:true,original:true,manual:false,help:false,omitted:false,
  exposedBeforeAnswer:false,correct:false,doubt:false,skill:'assumption',basisVersion:'1',condition:'if',exception:'none',
  editionFamily:'g',body:'m',choiceSet:'u',passage:'p'};
const rec={...first,attempt:'1',time:stamp(22),correct:true};
const newQ={...rec,source:'T',attempt:'2',time:stamp(23),year:2025,edition:'b',editionFamily:'h',
  body:'n',choiceSet:'v',passage:'q',firstExposure:true,exposureChecked:true,independent:true};
for(const subject of ['국어','영어','행정법','행정학']){
  test(subject+' · original recovery then independent transfer on three separate study days',()=>{
    const a={...first,subject},b={...rec,subject},c={...newQ,subject};
    const stage=(...rows)=>pointProgress(a,rows).stage;
    assert.equal(stage(c),'practice');
    assert.equal(stage(c,b,b,c),'confirmed');
    assert.equal(stage(b,c,{...a,attempt:'3',time:stamp(24)}),'practice');
    for(const patch of [{time:a.time},{keyRevision:'v2'},{edition:'b'},{original:false},{manual:true},
      {firstFinal:false},{doubt:true},{help:undefined},{exposedBeforeAnswer:true},{conflict:true},{attempt:a.attempt}]){
      assert.equal(stage({...b,...patch},c),'practice');
    }
    for(const patch of [{year:2023},{year:undefined},{passage:'p'},{editionFamily:'g'},{body:'m'},{choiceSet:'u'},
      {skill:'other'},{condition:'other'},{exception:undefined},{basisVersion:'old'},{firstExposure:false},
      {independent:false},{exposureChecked:undefined},{time:stamp(22)},{omitted:true},{attempt:b.attempt}]){
      assert.equal(stage(b,{...c,...patch}),'recovered');
    }
  });
}
test('comparison needs either explicit confusion or a verified wrong choice, never a broad pairing',()=>{
  const subject='행정법',p={id:'ab',subject,verified:true,a:'A',b:'B',version:'v1',rule:'scope'};
  const e={...first,subject,pair:p.id,version:'v1',kind:'choice',from:'A',to:'B',withdrawn:false,
    choiceVerified:true,answerPoint:'A',pickedPoint:'B',positivePrompt:true};
  const ask=(...rows)=>contrastSuggestion(subject,['A','B'],[p],rows);
  assert.equal(ask(),undefined);
  for(const patch of [{choiceVerified:false},{kind:'note'},{positivePrompt:false},{pickedPoint:'A'},{help:true},
    {withdrawn:true},{subject:'행정학'},{version:'old'}])assert.equal(ask({...e,...patch}),undefined);
  const other={...e,kind:'explicit',attempt:'other',from:'B',to:'A'};
  assert.equal(ask(e,e).count,1);
  assert.equal(ask(e,other).both,true);
  assert.equal(ask(e,{...other,attempt:e.attempt}),undefined);
  assert.equal(contrastSuggestion(subject,['A'],[p],[e]),undefined);
});
