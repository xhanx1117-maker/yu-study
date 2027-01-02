import {state} from './db.js';
import {themes} from './model.js';
import {paperLayer} from './paper-layer.js';
import {guidePage,topicName} from './guide-catalog.js';
import {pageThemes,guideSet} from './guide-set.js';
import {indexPractice} from './topic-practice-store.js';
import {withStatus,statusLine,recentPapers} from './workbook-ui.js';
import {readDrills} from './drill-preflight.js';

function element(tag,label){
  const node=document.createElement(tag);
  node.textContent=label;
  if(tag==='button')node.type='button';
  return node;
}
export async function openGuidePractice(subject,page,id,opener){
  if(document.querySelector('.guide-practice[open]'))return;
  const {main,panel,signal}=paperLayer(subject+' · '+page+'쪽 기출',opener);
  panel.classList.add('guide-practice');
  const status=element('p','이 쪽에 연결된 테마를 확인하고 있어요.');
  status.setAttribute('role','status');
  main.append(status);
  const current=()=>!signal.aborted&&panel.open;
  let busy=false;
  try{
    const archive=await state();
    if(!current())return;
    const topics=pageThemes(themes({schemaVersion:1,books:archive.books||[]}).map(guidePage),subject,page,id);
    if(!topics.length){status.textContent='이 쪽의 대표 테마를 확인할 수 없어요.';return}
    const index=await indexPractice(archive,subject,{signal,progress:(a,b)=>{
      if(current())status.textContent='기출 확인 중 · '+a+' / '+b;
    }});
    if(!current())return;
    status.textContent='대표 테마가 일치하는 기출을 최대 5문항씩 풀어요. 오답·△는 최근 풀이 기준이에요.';
    let count=0;
    for(const topic of topics){
      const all=guideSet(index.rows,topic),retry=guideSet(index.rows,topic,true);
      if(!all.length)continue;
      count++;
      const group=element('section','');
      group.append(element('h3',topicName(topic)));
      const same=all.length===retry.length&&all.every(r=>retry.includes(r));
      for(const [label,items] of [['기출',all],['오답·△',retry]]){
        if(!items.length||items===all&&same)continue;
        const title=subject+' · '+topicName(topic)+' · '+label;
        const button=element('button',label+' '+items.length+'문항');
        const refs=items.map(r=>({doc:r.doc.id,number:r.number}));
        const matches=recentPapers(archive,subject,'theme').find(({sheet,attempt})=>
          !attempt.confirmed&&attempt.board&&sheet.title===title&&sheet.attempts.at(-1)?.id===attempt.id&&
          sheet.refs.length===refs.length&&sheet.refs.every((r,i)=>r.doc===refs[i].doc&&r.number===refs[i].number));
        if(matches)button.textContent+=' 이어 풀기';
        group.append(button);
        button.onclick=async()=>{
          if(!current()||busy)return;
          busy=true;
          try{
            await withStatus(button,async life=>{
              const [{createPaper},{openWorkbook}]=await Promise.all([import('./workbook-pdf.js'),import('./workbook-board.js')]);
              if(!current()||!life.valid())return;
              let paper=matches?.sheet;
              if(!paper){
                const fresh=await state();
                const [{items:ready}]=await readDrills(fresh,[refs],{origin:'next',card:true,signal});
                if(!current()||!life.valid())return;
                if(ready.length!==items.length||!ready.every((r,i)=>r.key===items[i].key&&r.doc.hash===items[i].doc.hash&&
                   r.content===items[i].content&&r.primaryVerified&&r.ids[0]===topic.id&&
                   r.answers.length===items[i].answers.length&&r.answers.every(k=>items[i].answers.includes(k))))
                  throw Error('원문이나 정답을 확인할 수 없어요. 테마별 기출에서 다시 확인해 주세요.');
                paper=await createPaper({...life,items:ready,title,origin:'theme'});
              }
              if(!current()||!life.valid())return;
              // Preserve the underlying guide, its page, and the original
              // explanation. Do not mount another grading modal on top.
              await openWorkbook({...life,id:paper.id,attemptId:matches?.attempt.id,leave:async result=>{
                if(!current())return;
                const done=result.attempt?.confirmed;
                status.textContent=done?'채점 완료 · '+statusLine(result.sheet,result.attempt):
                  '테마별 기출에서 이어 풀 수 있어요.';
                for(const b of main.querySelectorAll('button'))b.hidden=true;
              }});
            });
          }catch(e){if(current())status.textContent=e.message||'지금은 문제를 열 수 없어요.'}
          finally{busy=false}
        };
      }
      main.append(group);
    }
    if(!count)status.textContent='이 쪽에서 정답과 대표 테마가 확인된 기출이 없어요.';
  }catch(e){if(current())status.textContent=e.message||'기출을 불러올 수 없어요.'}
}
