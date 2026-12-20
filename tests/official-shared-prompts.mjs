import test from 'node:test';
import assert from 'node:assert/strict';
import {readingParts,hasPrompt,officialSharedPrompt,officialPromptAreas,sharedPromptsFromLines} from '../src/official-shared-prompts.js';

const hash='bff50267bc396ce1d1932832ed9e729c5690d2e52c9e9942f7c9e1e582a749ca';
const correct='다음 사례에 대한 설명으로 옳은 것을 고르시오. (다툼이 있는 경우 판례에 의함)';
const incorrect=correct.replace('옳은','옳지 않은');
const run=(str,x=.52,base=.32,w=.41)=>({str,x,base,right:x+w,h:.012});

test('2022 common instructions retain polarity and are bound to the precise original',()=>{
  const doc={subject:'행정법',hash},areas=officialPromptAreas(doc);
  for(const n of [11,12,19,20]){
    assert.equal(officialSharedPrompt(doc,n),n<19?incorrect:correct);
    assert.equal(officialSharedPrompt({pdfHash:hash},n),officialSharedPrompt(doc,n));
    assert.equal(areas.get(n).page,n<19?2:3);
  }
  for(const n of [10,13,18,21])assert.equal(officialSharedPrompt(doc,n),'');
  const reprint={subject:'행정법',year:'2022',form:'가',hash:'different',pdfHash:hash};
  assert.equal(officialSharedPrompt(reprint,19),'');
  assert.equal(officialPromptAreas(reprint).size,0);
  assert.ok(hasPrompt('문 [ 19. 문 20.] 다음 사례에 대한 설명으로 옳은 것을 고르시오 . 다툼이 있는 경우 판례에 의함 ( )',correct));
  assert.ok(!hasPrompt(incorrect,correct));
  assert.ok(!hasPrompt(correct,''));
});

test('PDF run order, missing range separator, same-height left column and separate punctuation',()=>{
  const areas=new Map();
  const out=sharedPromptsFromLines([[],[],[
    run('문',.538,.33,.015),run('[',.531,.33,.007),run('19.',.56,.33,.022),
    run('문',.602,.33,.015),run('20.]',.624,.33,.028),
    run('다음 사례에 대한 설명으로 옳은 것을 고르시오',.658,.33,.314),run('.',.972,.33,.004),
    run('다툼이 있는 경우 판례에 의함',.536,.347,.197),run('(',.531,.347,.006),run(')',.733,.347,.006),
    run('문',.51,.364,.015),run('19.',.531,.364,.021),run('문 20.',.51,.61,.043),
    run('문 17. 왼쪽 열에 속한 질문은?',.02,.33,.46),run('다른 선지',.05,.347,.43)
  ]],{areas});
  assert.deepEqual([...out],[[19,correct],[20,correct]]);
  const area=areas.get(20);
  assert.deepEqual(areas.get(19),area);
  assert.ok(area.page===3&&area.x>.5&&area.y<.32&&area.y+area.h>.349&&area.y+area.h<.354);
});

test('explicit other ranges work without an edition digest, no inferred or conflicting prompts',()=>{
  const body=run('3. 본문',.52,.34);
  const head=run('※ ［3～4］ 다음 설명으로 옳은 것은?');
  assert.deepEqual([...sharedPromptsFromLines([[head,body]])],[[3,'다음 설명으로 옳은 것은?'],[4,'다음 설명으로 옳은 것은?']]);
  for(const bad of [
    [head,run('4. 다른 번호',.52,.34)],
    [run('[3 4] 다음 설명으로 옳은 것은?'),body],
    [run('[4~3] 다음 설명으로 옳은 것은?'),body],
    [run('[3~4] 다음 글을 읽고 물음에 답하시오.'),body],
    [run('[3~4] 다음 사례를 읽고'),body],
    [head,run('별도의 사례가 이어집니다.',.52,.336),run('3. 본문',.52,.35)]
  ])assert.equal(sharedPromptsFromLines([bad]).size,0);
  const areas=new Map();
  const conflicting=sharedPromptsFromLines([[head,body],[run('[3~4] 다음 설명으로 옳지 않은 것은?'),body]],{areas});
  assert.equal(conflicting.size,0);
  assert.equal(areas.size,0);
});

test('display-only shared stems stay on the right questions, never the preceding choice',()=>{
  for(const [first,lead] of [[11,incorrect],[19,correct]]){
    const parts=Object.freeze(['','사례','','가','나','다','라']);
    const suffix=' ※ [문 '+first+'. ～ 문 '+(first+1)+'.] '+lead;
    const prev=Object.freeze([...parts.slice(0,-1),'라'+suffix]);
    assert.deepEqual(readingParts({hash},first-1,prev),parts);
    assert.equal(readingParts({hash},first-1,[...prev.slice(0,-1),'라'+suffix+' 새 조건']).at(-1),'라'+suffix+' 새 조건');
    for(const n of [first,first+1]){
      const copy=readingParts({},n,parts,hash);
      assert.deepEqual(copy,[lead,...parts.slice(1)]);
      assert.equal(readingParts({hash},n,copy),copy);
      assert.equal(readingParts({hash:'other'},n,parts,hash),parts);
      assert.equal(readingParts({hash},n,['',lead.split(' (')[0],'사례'])[0],'');
    }
    assert.equal(parts[0],'');
  }
});
