import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedPromptsFromLines} from '../src/official-shared-prompts.js';
import {examSource,missingInstruction,withInstructions} from '../src/admin-form.js';

const grammar='밑줄 친 부분 중 어법상 옳지 않은 것을 고르시오.';
const blank='밑줄 친 부분에 들어갈 말로 가장 적절한 것을 고르시오.';
const run=(str,x=.04,base=.1,w=.4)=>({str,x,base,right:x+w,h:.012});
const head=run('[13~14] '+grammar),body=run('13. The example',.04,.12);

test('separate full-width digits, wraps and columns preserve the original range and negation',()=>{
  const areas=new Map();
  const result=sharedPromptsFromLines([[
    run('19. New text',.52,.136),run('것을 고르시오.',.56,.118),
    run('※ ［１９～２０］ 밑줄 친 부분에 들어갈 말로 가장 적절한',.52),
    run('13',.047,.1,.014),run('[',.04,.1,.007),run('∼14] '+grammar,.061),body
  ]],{areas});
  assert.deepEqual([...result],[[13,grammar],[14,grammar],[19,blank],[20,blank]]);
  assert.equal(areas.get(14).page,1);
  assert.ok(areas.get(14).x+areas.get(14).w<.5);
  assert.ok(areas.get(19).y+areas.get(19).h<.136);
});

test('ambiguous ranges, decimals, cross-column markers, intervening material and unrelated passages stay out',()=>{
  for(const lines of [
    [head,run('14. Wrong first',.04,.12)], [head,run('13.5 percent',.04,.12)],
    [head,run('13. Same line',.46,.1)], [head,run('13.',.04,.25)],
    [run('[13~14] '+grammar,.46,.1,.03),run('13.',.52,.12)],
    [head,run('표',.24,.112),run('13.',.04,.13)],
    [run('[13 14] '+grammar),body],[run('[13~14] 다음 글을 읽고 물음에 답하시오.'),body],
    [run('[13~14] 밑줄 친 부분은 보기이다. 옳은 것을 고르시오.'),body],
    [run('④ [13~14] '+grammar),body],[run('[13~14] 밑줄 친 부분 중'),body]
  ])assert.equal(sharedPromptsFromLines([lines]).size,0,JSON.stringify(lines));
  const areas=new Map();
  assert.equal(sharedPromptsFromLines([[head,body]],{count:13}).size,0);
  assert.equal(sharedPromptsFromLines([[head,body],[run('[13~14] '+blank),body]],{areas}).size,0);
  assert.equal(areas.size,0);
});

test('only source papers participate and a prompt inside a retained crop is never repeated',()=>{
  const areas=new Map(),prompts=sharedPromptsFromLines([[head,body]],{areas});
  const info={areas,prompts},text={page:1,x:.015,w:.47,y:.21,h:.1};
  for(const subject of ['국어','영어','행정법','행정학']){
    const doc={subject};
    assert.ok(examSource(doc));
    assert.ok(!examSource({subject,practicePaper:{}})&&!examSource({subject,generatedItem:true}));
    const row={doc,question:{number:14,regions:[text]}};
    assert.equal(missingInstruction(row.question,info),grammar);
    const contained={...text,y:.05,h:.25};
    const original={...row,question:{number:13,regions:[contained]}};
    assert.equal(missingInstruction(original.question,info),undefined);
    if(subject==='국어'||subject==='영어'){
      const passage={...contained,h:.11,shared:true};
      const both={...row,requiresPassage:true,question:{number:14,regions:[passage,text]}};
      assert.equal(missingInstruction(both.question,info),undefined);
    }else{
      const copy=withInstructions(original,info);
      assert.deepEqual(copy.question.regions,[contained]);
      assert.equal(copy.instruction,undefined);
    }
  }
});
