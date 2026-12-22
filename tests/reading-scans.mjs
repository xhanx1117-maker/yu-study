import test from 'node:test';
import assert from 'node:assert/strict';
import {withScannedOriginal} from '../src/reading-scans.js';
import {usableRegion} from '../src/region-records.js';

const papers=[
  ['058b7b6e212b90812bb54d46d73969f8c5b9bc99f23d32b13c01b7cec2999e10','행정법',25,
    [1,1,-1,2,2,-2,-2,3,3,-3,-3,4,4,-4,5,-5,-5,6,6,-6,-6,7,-7,8,-8]],
  ['93443f2e0b51f750e3085fcdbb25c1518eb8c51a168328bb13b40359df194a4e','행정법',25,
    [1,1,-1,2,2,-2,3,3,-3,-3,4,-4,-4,5,5,-5,-5,6,6,-6,-6,7,7,-7,-7]],
  ['d9efd1d18038f5499cad35ecddd1dbfa4836c0a5c252f2659c3d1cf126ae1d24','행정법',20,
    [1,1,-1,-1,2,2,-2,-2,3,3,-3,-3,4,4,-4,-4,5,5,-5,-5]],
  ['21f1a6bf605979369546ef1c53bb74d07cbd1f2e56808b190169c1bbcd1b31c9','행정법',20,
    [1,1,-1,-1,2,2,-2,-2,3,3,-3,-3,4,4,4,-4,-4,5,5,-5]],
  ['c2c313cbfe00b17318bc00281ff3a6c56085351a4bccfb224f0418f3b147ff59','행정법',20,
    [0,0,0,0,0,0,0,0,-2,-2,0,0,0,0,0,0,0,0,-4,-4]],
  ['38fd3e9c4f99e5a89070f06ad05b608a66a09b62ebf6c4212bdd6f68677defe0','행정학',20,
    [0,0,0,0,0,0,0,0,-2,-2,0,0,0,0,0,0,-3,-3,4,4]]
];

test('verified scans open the correct page and column without overlapping adjacent questions',()=>{
  let found=0;
  for(const [hash,subject,count,pages] of papers){
    const doc={hash,subject,count},bottoms=new Map();
    for(const [i,page] of pages.entries()){
      const row={doc,number:i+1};
      const view=withScannedOriginal(row);
      if(!page){assert.equal(view,row);continue}
      found++;
      assert.equal(view.crop.question.number,i+1);
      const [box]=view.crop.question.regions;
      assert.ok(usableRegion(box));
      assert.equal(box.page,Math.abs(page));
      assert.ok(page<0?box.x>0.5:box.x+box.w<0.5);
      assert.ok(box.y>(bottoms.get(page)||0));
      bottoms.set(page,box.y+box.h);
    }
  }
  assert.equal(found,100);
});

test('known scans replace merged automatic text only in the reader and protect personal originals',()=>{
  const [hash,subject,count]=papers[4],number=9;
  const doc={hash,subject,count,detected:{9:{reviewed:false,text:'9. 앞 문항 10. 뒤 문항'}}};
  const row={doc,number,notes:[],text:doc.detected[9].text,answer:{value:1}};
  const before=structuredClone(row);
  const view=withScannedOriginal(row);
  assert.equal(view.text,'');
  assert.equal(view.answer,row.answer);
  assert.equal(view.notes,row.notes);
  assert.deepEqual(row,before);
  for(const change of [
    {doc:{...doc,hash:hash.slice(0,62)+'ff'}},{doc:{...doc,count:25}},{doc:{...doc,subject:'국어'}},
    {doc:{...doc,detected:{9:{reviewed:true}}}},{doc:{...doc,deleted:true}},
    {number:'9'},{number:0},{number:21},{parts:['지문']},{question:{reviewed:true}},
    {question:{text:'직접 입력'}},{question:{regions:[{page:1}]}},
    {notes:[{originalChoices:['직접 입력']}]},
    {notes:[{personalExplanation:true,sourceFileHash:'a',originalRegions:[{}]}]}
  ]){
    const other={...row,...change};
    assert.equal(withScannedOriginal(other),other);
  }
});
