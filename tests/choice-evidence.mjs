import test from 'node:test';
import assert from 'node:assert/strict';
import {alignInk,combinationFix,exactRanges} from '../src/choice-ink-model.js';
import {scanMatches} from '../src/choice-scan.js';
import examIndex from '../src/choice-ink-index.js';
import {markedInk,originalInk} from '../src/recall-ink.js';
import {reviewedInk} from '../src/recall-ink-data.js';
import {reviewKey} from '../src/recall-review.js';
import {findWords,findMarkup,compareWords,comparison} from '../src/recall-find.js';
import {startCue} from '../src/lesson-starts.js';
import editions from '../src/lesson-start-index.js';
import {b5ByCode,b5Catalog} from '../src/b5-types.js';

test('matching spans tolerate PDF wrapping, never letter changes, extra numbers, overlaps or split Unicode',()=>{
  const source='사월 사월 오월',shown='사 월\n사월\t오 월';
  const result=alignInk(source,[3,5,6,8],shown);
  assert.deepEqual(result,[4,6,7,10]);
  assert.equal(shown.slice(...result.slice(0,2)),'사월');
  for(const s of [shown.replace('사','오'),'①'+shown,shown.trim().slice(1),'',null])
    assert.equal(alignInk(source,[0,2],s),undefined);
  for(const invalid of [null,[],[-1,2],[0],[2,2],[2,3],[7,9],[2.5,4],[0,4,3,5],[4,5,0,1]])
    assert.equal(alignInk(source,invalid,shown),undefined);
  assert.deepEqual(alignInk('😀나',[0,2],' 😀 나'),[1,3]);
  assert.equal(exactRanges('😀나',[1,2]),false);
  assert.equal(exactRanges('😀나',[0,1]),false);
  assert.ok(exactRanges('두곳',[0,1,1,2]));
  assert.equal(markedInk('가<나',[1,2],'수정').html,'가<mark class="rc-error">&lt;</mark>나');
});

test('card-only context is never painted on a source and an ambiguous duplicate stays unmarked',()=>{
  const raw='금요일과 금요일 사이',item={id:'ox-'+'e'.repeat(64),subject:'행정학',kind:'ox',heading:'회의',
    context:'회의 안내',front:raw,statement:raw,reason:'날짜 확인',verdict:'X'};
  const prefix='회의는 ',text=prefix+raw;
  function check(prompt,ranges,fn){
    const key=reviewKey(item,prompt);
    assert.ok(!reviewedInk.has(key));
    reviewedInk.set(key,[ranges,'월요일']);
    try{fn()}finally{reviewedInk.delete(key)}
  }
  check(text,[prefix.length+5,prefix.length+8],()=>{
    assert.deepEqual(originalInk(item,text).ranges,[5,8]);
    for(const c of [{verdict:'O'},{reason:'바뀐 근거'},{heading:'다른 회의'},{front:'다른 원문'},{context:''}])
      assert.equal(originalInk({...item,...c},text),undefined);
  });
  check(text,[0,3],()=>assert.equal(originalInk(item,text),undefined));
  check('회의는 금요일 이후',[4,7],()=>assert.equal(originalInk(item,'회의는 금요일 이후'),undefined));
});

test('a missing term is an addition, a changed order is a sequence, neither is a false statement',()=>{
  assert.deepEqual(combinationFix('ㄱㄷ',[1,2],'set',['ㄴ']),['조합 수정','ㄷ 제외 · ㄴ 추가']);
  assert.deepEqual(combinationFix('ㄱ',[],'set',['ㄴ']),['조합 수정','ㄴ 추가']);
  assert.deepEqual(combinationFix('ㄱㄴ',[0,1],'set',[]),['조합 수정','ㄱ 제외']);
  assert.deepEqual(combinationFix('ㄷㄱ',[0,1,1,2],'order',['ㄱ','ㄷ']),['바른 순서','ㄱ → ㄷ']);
  assert.deepEqual(combinationFix('OX',[0,1],'sequence',['X','X']),['판정 순서','X X']);
  assert.equal(combinationFix('ㄱ',[],'set',[]),undefined);
  assert.equal(combinationFix('ㄱ',[0,2],'set',['ㄴ']),undefined);
  assert.equal(combinationFix('ㄱ',[0,1],'invalid',['ㄴ']),undefined);
});

test('every supplemental entry binds to one source and one option, with bounded scan coordinates or a complete proof',()=>{
  const n={sentence:0,crop:0,set:0,sequence:0,order:0},key=/^[0-9a-f]{32}$/;
  for(const [id,[shown,ranges,basis,expected,answer]]of Object.entries(examIndex)){
    assert.match(id,/^[0-9a-f]{32}[1-5]$/);
    if(Array.isArray(basis)){
      assert.match(expected,key);
      assert.ok(basis.length&&exactRanges('가'.repeat(basis.at(-1)),basis));
    }
    if(shown===null){
      n.crop++;
      const [page,x,y,w,h,width,height]=ranges;
      const crop={hash:'pdf',number:12,page,x:x/10000,y:y/10000,w:w/10000,h:h/10000};
      const row={doc:{hash:crop.hash},number:crop.number},canvas={width,height};
      assert.ok(scanMatches(crop,row,ranges,canvas));
      for(const change of [{hash:'another'},{number:13},{page:page+1},{x:crop.x+.0005},{h:crop.h+.003}])
        assert.equal(scanMatches({...crop,...change},row,ranges,canvas),false);
      assert.equal(scanMatches(crop,row,ranges,{width:width+3,height}),false);
      assert.equal(scanMatches(crop,row,[...ranges,4],canvas),false);
      for(const [a,b,c,d]of answer)assert.ok(a>=0&&b>=0&&c>0&&d>0&&a+c<=width&&b+d<=height);
    }else{
      assert.match(shown,key);
      const placeholder='가'.repeat(ranges.at(-1)||1);
      assert.ok(exactRanges(placeholder,ranges));
      if(Array.isArray(basis))n.sentence++;
      else{
        assert.ok(answer>=1&&answer<=5&&answer!==Number(id.at(-1)));
        assert.ok(combinationFix(placeholder,ranges,basis,expected));
        n[basis]++;
      }
    }
  }
  for(const count of Object.values(n))assert.ok(count>0);
});

test('the word picker counts distinct evidence spans after reveal and never embeds the solution in a prompt',()=>{
  const raw='가끔  노란 꽃을\n두 송이 <본다> .';
  const tokens=findWords(raw),choices=new Set([1,2,4,5]);
  assert.equal(tokens.length,6);
  const html=findMarkup(raw,{at:2,words:choices});
  assert.ok(!/rc-error|data-hit|정답|바로잡기/.test(html));
  assert.ok(html.includes('&lt;본다&gt;'));
  assert.equal((html.match(/tabindex="0"/g)||[]).length,1);
  const ink={ranges:[tokens[1].a,tokens[2].b,tokens[4].a,tokens[4].b]};
  const {hits,count,extra}=compareWords(raw,choices,ink.ranges);
  assert.deepEqual([hits,count,extra],[2,2,1]);
  const v={guesses:new Map([['test',choices]])};
  assert.match(comparison(v,{id:'test',verdict:'O'},raw),/없어요/);
  assert.match(comparison(v,{id:'test',verdict:'X'},raw),/직접 대조/);
  assert.match(comparison(v,{id:'test',verdict:'X'},raw,ink),/더 짚은 말 1개/);
  choices.delete(5);
  assert.match(comparison(v,{id:'test',verdict:'X'},raw,ink),/모두/);
  assert.equal(comparison({}, {id:'test',verdict:'X'},raw,ink),'');
});

test('opening cues honor the visible subject, exact type, overrides and cleared links',()=>{
  for(const t of b5Catalog){
    assert.ok(startCue(t,t.subject).trim());
    assert.equal(startCue(null,t.subject),'');
    assert.equal(startCue(t,'다른 과목'),'');
    assert.equal(startCue({...t,id:'mismatch'},t.subject),'');
  }
  for(const [fingerprint,slot]of Object.entries(editions)){
    assert.match(fingerprint,/^[0-9a-f]{32}$/);
    const t=b5ByCode.get(slot[0]);
    assert.ok(t&&slot[1]?.trim());
    assert.equal(startCue(t,t.subject,slot),slot[1]);
    assert.equal(startCue(t,t.subject,['other',slot[1]]),startCue(t,t.subject));
  }
});
