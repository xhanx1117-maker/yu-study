import test from 'node:test';
import assert from 'node:assert/strict';
import {installShell} from '../scripts/cache-shell.mjs';

test('offline installation retries one failed chunk and preserves the previous shell on failure',async t=>{
  const index='https://example.test/index.html';
  const files=[index,...Array.from({length:26},(_,n)=>'https://example.test/font-'+n)];
  const previous=new Map([[index,'previous release']]),stores=new Map([['old',previous]]);
  const attempts=new Map();
  let failAlways=false,loseEntry=false;
  t.mock.method(globalThis,'fetch',async()=>new Response('new-release'));
  Object.defineProperty(globalThis,'caches',{configurable:true,value:{
    async open(name){
      const entries=stores.get(name)||new Map();stores.set(name,entries);
      return {async addAll(requests){
        assert.ok(requests.length<=12);
        const first=requests[0].url,count=(attempts.get(first)||0)+1;attempts.set(first,count);
        if(first.endsWith('font-12')&&(failAlways||count===1))throw Error('HTTP 503');
        for(const request of requests)entries.set(request.url,true);
      },async put(url,response){
        entries.set(url,await response.text());
        if(loseEntry)entries.delete(files[1]);
      },async keys(){return [...entries.keys()].map(url=>({url}))}};
    },
    async delete(name){return stores.delete(name)}
  }});
  t.after(()=>{delete globalThis.caches});
  await installShell('new',files,index,'new-release');
  assert.equal(stores.get('new').size,files.length);
  assert.deepEqual([...attempts.values()],[1,2,1]);
  attempts.clear();failAlways=true;
  await assert.rejects(installShell('candidate',files,index,'new-release'),/503/);
  assert.equal(stores.has('candidate'),false);
  assert.equal(stores.get('old').get(index),'previous release');
  assert.equal(stores.get('new').size,files.length);
  assert.deepEqual([...attempts.values()],[1,3]);
  failAlways=false;loseEntry=true;
  await assert.rejects(installShell('evicted',files,index,'new-release'),/Incomplete offline/);
  assert.equal(stores.has('evicted'),false);
  assert.equal(stores.get('new').size,files.length);
  assert.equal(stores.get('old').get(index),'previous release');
});

test('offline repair checks the release, downloads only missing static files and keeps surviving entries',async t=>{
  const index='https://example.test/index.html',one='https://example.test/one.js',two='https://example.test/two.js';
  const files=[index,one,two],saved=new Map([[index,'unchanged'],[one,'saved']]);
  let reads=0,downloads=[],version='correct',fail=false;
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,index);reads++;return new Response(version);
  });
  Object.defineProperty(globalThis,'caches',{configurable:true,value:{
    async open(key){
      assert.equal(key,'active');
      return {
        async keys(){return [...saved.keys()].map(url=>({url}))},
        async addAll(requests){
          if(fail)throw Error('Offline');
          for(const {url} of requests){downloads.push(url);saved.set(url,'new')}
        },
        async put(url,body){saved.set(url,await body.text())}
      };
    },
    async delete(){assert.fail('The live cache must survive a failed repair')}
  }});
  t.after(()=>{delete globalThis.caches});
  const repair=()=>installShell('active',files,index,'correct',true);
  await repair();assert.deepEqual(downloads,[two]);assert.equal(saved.get(index),'unchanged');
  await repair();assert.equal(reads,1);assert.deepEqual(downloads,[two]);
  saved.delete(two);version='other';
  await assert.rejects(repair(),/does not belong/);assert.deepEqual(downloads,[two]);
  assert.equal(saved.get(index),'unchanged');assert.equal(saved.get(one),'saved');
  version='correct';fail=true;
  await assert.rejects(repair(),/Offline/);assert.equal(saved.get(one),'saved');
  fail=false;saved.clear();downloads=[];
  await repair();assert.deepEqual(downloads,[one,two]);assert.equal(saved.get(index),'correct');
});
