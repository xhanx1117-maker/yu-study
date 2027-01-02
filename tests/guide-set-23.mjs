import test from 'node:test';
import assert from 'node:assert/strict';
import {guideSet,pageThemes} from '../src/guide-set.js';
import {guidePage} from '../src/guide-catalog.js';
const subject='행정법',topic=guidePage({subject,number:1,id:'AL-01'});
const row=(stable,status='미풀이',other={})=>({subject,doc:{},stable,status,
  primaryVerified:true,ids:[topic.id],answers:['1'],...other});
test('on one shared page the selected primary theme comes first, never another subject',()=>{
  const b=guidePage({subject,number:2,id:'AL-02'});
  const catalog=[topic,b,{...topic,subject:'행정학'},undefined,{...topic,start:4,end:5}];
  assert.deepEqual(pageThemes(catalog,subject,3,b.id),[b,topic]);
  assert.deepEqual(pageThemes(catalog,'국어',3,b.id),[]);
});
test('exclude secondary matches, conflicts, copies, missing keys and hidden papers',()=>{
  const rows=[{ids:['AL-02',topic.id]},{primaryVerified:false},{answers:[]},{conflict:true},{doc:{deleted:true}},
    {copies:[{primaryVerified:true,ids:['AL-02']}]},{doc:{libraryHidden:true}},{textOnly:true}].map((o,i)=>row(i+1,'오답',o));
  assert.deepEqual(guideSet(rows,topic),[]);
  const set=[row('a','△'),row('b','정답'),row('c'),row('c'),row('d','오답'),row('e'),row('f')];
  assert.deepEqual(guideSet(set,topic).map(r=>r.stable),['c','e','f','a','b']);
  assert.deepEqual(guideSet(set,topic,true).map(r=>r.stable),['d','a']);
});
