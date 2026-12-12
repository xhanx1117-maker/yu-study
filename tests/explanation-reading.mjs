import assert from 'node:assert/strict';
import test from 'node:test';
import {displayedAnswer,explanationBlocks} from '../src/explanation-presentation.js';
import {readingHtml} from '../src/question-reading.js';

const note={title:'기준 비교',body:'올바르지 않은 진술을 고른다.',origin:'사용자',answer:'2',
  options:[{number:1,ox:'O',reason:'첫 번째 이유'},{number:2,ox:'X',reason:'두 번째 이유'}],
  takeaway:'기준일을 확인한다.',sources:['저장한 자료 <1>'],asOf:'2026-11-30',
  law:{atExam:'당시의 판단',current:'기준일의 판단'}};

test('negative stem retains an X verdict for the official answer on screen and in print',()=>{
  const q={answer:'2',status:'공개 정답',parts:['','옳지 않은 것은?','','첫째','둘째']};
  const html=readingHtml(q,[note],'해설 자료 미보유');
  for(const [pattern,count] of [[/class="correct-number">2/g,1],[/aria-label="틀린 진술">X/g,1],[/해설 자료 미보유/g,0]])assert.equal([...html.matchAll(pattern)].length,count);
  assert.ok(html.indexOf('정답 근거')<html.indexOf('선지별 해설'));
  assert.ok(html.indexOf('선지별 해설')<html.indexOf('출제 당시와 기준일'));
  assert.doesNotMatch(html,/저장한 자료|검토 전|source-line/);
  const blocks=explanationBlocks(note,q,{includeStem:true});
  assert.equal(blocks[0].text,q.parts[1]);
  assert.deepEqual(blocks[1].numbers,['2']);
  assert.deepEqual(blocks.filter(b=>b.kind==='choice').map(b=>b.text),['1번 선지 · O · 첫째','2번 선지 · X · 둘째']);
  assert.ok(blocks.some(b=>b.text==='현행·검토 기준 · 기준일의 판단'));
});

test('multiple official answers keep separate badges and an unresolved conflict overrides a proposed key',()=>{
  assert.deepEqual(displayedAnswer({answer:'②,④'},[note]).numbers,['2','4']);
  assert.deepEqual(displayedAnswer({status:'검토 필요'},[note]),{value:'',label:'검토 필요',numbers:[]});
  assert.match(readingHtml(undefined,[],'해설 PDF 보유'),/해설 PDF 보유/);
  assert.equal(displayedAnswer(undefined,[note]).label,'사용자 제시 답');
  assert.deepEqual(displayedAnswer(undefined,[note,{...note,answer:'3'}]),{value:'',label:'검토 필요',numbers:[]});
  const verified={...note,answerComparison:'일치',personalExplanation:true};
  assert.equal(displayedAnswer({answer:'2',status:'가답안'},[verified]).label,'가답안');
  assert.equal(displayedAnswer({answer:'2',status:'검토 필요'},[verified]).label,'검토 필요');
});

test('explanation original starts closed and five-plus choices preserve numbering and unknown verdicts',()=>{
  const item={...note,personalExplanation:true,sourceFileHash:'source',originalRegions:[{page:1}],
    options:[...note.options,{number:5,ox:'',reason:'판정 미입력'},{number:10,ox:'X',reason:'장문'}]};
  const html=readingHtml({answer:'1'},[item],'',{originalContent:'<article>원문</article>'});
  assert.match(html,/<details class="reading-original"><summary>원본 문제 보기<\/summary><article>원문<\/article><div class="crops" data-reading-original/);
  assert.match(html,/5\.<\/span><b data-verdict="" aria-label=""><\/b>/);
  assert.match(html,/10\.<\/span><b data-verdict="X"/);
});

test('explicit combinations show the final choice and keep each recorded verdict with its source wording',()=>{
  const q={answer:'2',status:'공개 정답',parts:['','보기 조합','ㄱ, ㄴ, ㄷ','ㄱ, ㄴ','ㄴ, ㄷ']};
  const html=readingHtml(q,[note],'');
  assert.match(html,/class="reading-final-combination">ㄴ, ㄷ</);
  assert.match(html,/class="option-source">ㄱ, ㄴ<\/div><p>첫 번째 이유<\/p>/);
  assert.match(html,/aria-label="틀린 진술">X<\/b><\/div><div class="option-content"><div class="option-source">ㄴ, ㄷ</);
  const local=readingHtml({answer:'2'},[note],'',{text:'다음의 판단은? ① ㄱ, ㄴ ② ㄴ, ㄷ'});
  assert.match(local,/class="reading-final-combination">ㄴ, ㄷ</);
  const regular=readingHtml({...q,parts:['','','','ㄱ을 검토한다.','ㄴ을 검토한다.']},[note],'');
  assert.doesNotMatch(regular,/reading-final-combination/);
});

test('hides embedded metadata in screen and print, keeps the original records and genuine legal and answer warnings',()=>{
  const q={status:'공개 정답',answer:'1'};
  const item={...note,body:'행정절차법 제21조 · https://example.com/inspect\n출처: https://example.com/archive',
    options:[{number:1,ox:'X',reason:'판례 2013두9287 [판결문](https://example.com/case)'}],
    law:{atExam:'구법 판례 유지',current:'개정법 제7조 적용',checkedAt:'2026-12-10',status:'검토 완료'}};
  const before=structuredClone(item);
  const html=readingHtml(q,[item],'');
  assert.match(html,/행정절차법 제21조/);assert.match(html,/2013두9287/);assert.match(html,/개정법 제7조 적용/);
  assert.match(html,/정답표와 저장된 해설의 제시 답이 다릅니다/);
  const print=explanationBlocks(item,q).map(block=>block.text).join(' ');
  for(const value of [html,print])assert.doesNotMatch(value,/https?:|저장한 자료|출처 및 검토|2026-12-10|2026-11-30/);
  assert.deepEqual(item,before);
});

test('reading hides source fields without changing saved explanations, verdicts or legal dates',()=>{
  const item={...note,origin:'ChatGPT',body:'자료 확인일: 2026-12-10\n문제지·정답표 출처: 인사혁신처 cyber.go.kr/a?b=c\nChatGPT · 개인 학습 해설 · 검토 완료\n권리·의무는 2025. 1. 1. 개정법 제7조에 따른다.',
    takeaway:'정답표 출처: www.example.com',options:[{number:2,ox:'X',reason:'대법원 2013두9287 · https://example.com/long'}]};
  const before=structuredClone(item),html=readingHtml(null,[item],'');
  assert.doesNotMatch(html,/출처|ChatGPT|개인 학습 해설|검토 완료|cyber|2026-12|example|핵심 정리|인사혁신처|· <\/p>/);
  assert.match(html,/권리·의무는 2025\. 1\. 1\. 개정법 제7조/);
  assert.match(html,/대법원 2013두9287/);
  assert.match(html,/data-verdict="X"/);
  assert.match(html,/해설 제시 답/);
  const warning=readingHtml({answer:'2',crosscheck:'정답 불일치'},[{...item,body:'검토일 · 2026-12-10'}],'');
  assert.match(warning,/정답 불일치/);assert.doesNotMatch(warning,/2026-12-10/);
  assert.doesNotMatch(readingHtml(null,[{...item,body:'출처: example.org'}],''),/reading-reason|정답 근거/);
  assert.deepEqual(item,before);
});
