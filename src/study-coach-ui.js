import {analysisArchive} from './analysis-policy.js';
import {practiceQuestion} from './practice-paper.js';
import {queryStudy} from './study-query.js';
import {sourceAnnotations} from './mark-details.js';
import {compareLog,auditNote,learningReport} from './learning-report.js';
import {esc,guard,modal,pick,mayLeaveModal} from './ui.js';
import {state,change,hash,get,transaction} from './db.js';
import {download} from './backup.js';
import {notebookIndex} from './notebook-model.js';
import {resourcesFor,proofKeys} from './resource-store.js';
import {resourceIndex} from './study-resources.js';
import {bankQuestions,registerBankPaper} from './official-bank.js';
import {officialSource} from './exchange-ui.js';
import {materialIndex,materialKind} from './materials.js';
import {localAnswers,questionAnswer} from './reading-answers.js';
import {regionRecord} from './region-records.js';
import {recommendationYears} from './recommendation-years.js';
import {studyDay} from './study-events.js';
import {gradeSummary} from './paper-grading.js';
import {coachPaperRef,coachKinds,coachQuestion,scopedWrongRows,parseCoachPlan,coachPrompt} from './study-coach.js';

function availablePapers(s,resources){
  const byRef=new Map();
  const originals=[...s.documents,...resources.virtual].filter(d=>materialKind(d)==='문제지');
  const years=recommendationYears(originals,d=>resources.paperFor(d),studyDay(new Date()));
  for(const doc of originals){
    if(!years.has(doc.id)||doc.deleted||doc.libraryHidden||resources.aliases.has(doc.id)||resources.exactCopies.has(doc.id))continue;
    const p=resources.paperFor(doc);
    const ref=coachPaperRef(doc,p);
    if(!byRef.has(ref))byRef.set(ref,{...doc,heldYear:years.get(doc.id)});else byRef.set(ref,null);
  }
  return new Map([...byRef].filter(([,doc])=>doc));
}

async function coachExport(s,resources,papers,rows,subject,range,audit){
  const annotations=sourceAnnotations(s);
  const keys=new Map(),officialRows=new Map(),issues=new Map(),regions=new Map(),archive=new Map(s.sessions.map(a=>[a.id,a]));
  const links=materialIndex(s.documents),questions=[];
  for(const row of rows){
    const {doc,question:q}=row,p=resources.paperFor(doc),n=q.number;
    const notes=[...(resources.notesFor(doc).get(n)?.values()||[])];
    if(p&&!officialRows.has(p.id)){
      try{officialRows.set(p.id,new Map((await bankQuestions(p)).map(r=>[r.number,r])))}
      catch(error){officialRows.set(p.id,new Map());issues.set(p.id,error.message)}
    }
    const entry=officialRows.get(p?.id)?.get(n);
    const created=practiceQuestion(doc,n);
    if(!created&&!entry?.answer&&!keys.has(doc.id)){
      try{keys.set(doc.id,await localAnswers(doc,links.groupFor(doc.id)))}
      catch(error){keys.set(doc.id,new Map());issues.set(doc.id,error.message)}
    }
    const answer=questionAnswer(entry,keys.get(doc.id)?.get(n),new Set(q.solution?.answer?[String(q.solution.answer)]:[]),created,notes);
    if(!entry&&doc.externalRegions&&!regions.has(doc.id))regions.set(doc.id,await get('meta','auto-regions:'+doc.id+':'+doc.hash));
    const source=entry?{...officialSource(p,entry),officialId:entry.id}:created?.practice?
      {parts:[created.passage||'',created.prompt,'',...created.choices]}:{text:regionRecord(doc,q).text||regions.get(doc.id)?.[n]?.text||''};
    const item=coachQuestion(row,source,archive,notes,answer,annotations);
    if(created?.practice)item.practiceExplanation={solution:created.solution,optionReasons:created.optionReasons,round:doc.practicePaper.round};
    const warnings=[issues.get(p?.id),issues.get(doc.id)].filter(Boolean);
    if(warnings.length)item.sourceIssues=warnings;
    if(q.solution?.doc)item.linkedExplanation={documentId:q.solution.doc,page:q.solution.page??null};
    if(doc.generatedItem?.solution)item.generatedExplanation={body:doc.generatedItem.solution,optionReasons:doc.generatedItem.optionReasons||[],sources:doc.generatedItem.sources||[]};
    questions.push(item);
  }
  const permitted=new Map(s.documents.filter(d=>!d.deleted&&(!subject||d.subject===subject)).map(d=>[d.id,d]));
  const attempts=s.sessions.flatMap(a=>{
    const doc=permitted.get(a.doc),time=a.solvedAt||a.grading?.updated,day=studyDay(time);
    if(a.kind==='worksheet'||!doc||!day||day<range[0]||day>range[1])return [];
    return [{id:a.id,paperId:a.doc,title:doc.title,form:doc.form||'',subject:doc.subject,date:time,kind:a.kind||'paper',
      ...(a.grading?{confirmed:a.grading.confirmed,minutes:a.grading.minutes??null,wrongNumbers:a.grading.wrong,score:gradeSummary(a)?.score??null}:{})}];
  });
  const [{personalStudy},files]=await Promise.all([import('./study-brief.js'),
    transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done))]);
  return {format:'yu-study-coach-record',version:1,today:studyDay(new Date()),personalStudy:personalStudy(s,resources,papers,new Set(files),subject,range),subject:subject||'전체',period:{from:range[0]||null,to:range[1],timezone:'Asia/Seoul'},
    questions,attempts,audit,learning:learningReport(s,resources,subject,range,s.paceTargets),availablePapers:[...papers].filter(([,d])=>!subject||d.subject===subject).map(([ref,d])=>({ref,title:d.title,heldYear:d.heldYear,subject:d.subject,form:d.form||'',count:d.count})),
    responseFormat:{format:'yu-study-coach-plan',version:1,taskFields:['day','type','title','instruction','questionIds'],types:coachKinds,
      guidance:'기록된 근거만 사용하세요. review와 weakness는 questions의 id를, paper는 personalStudy.nextCandidates의 ref만 paperRef로 사용합니다. 날짜는 YYYY-MM-DD입니다.'}};
}

export async function openStudyCoach({subject,range},hooks){
  const raw=await state(),s=analysisArchive(raw),resources=await resourcesFor(raw),index=notebookIndex(s,{resources});
  const papers=availablePapers(s,resources),rows=scopedWrongRows(index.rows,subject,range);
  const log=await queryStudy(range[0]||'0001-01-01',range[1],subject||'');
  const allowed=new Set(s.sessions.map(a=>a.id));
  const audit=compareLog(s,raw===s?log:log.filter(e=>!e.session||allowed.has(e.session)),rows);
  const mismatches=[...audit.logOnly,...audit.notebookOnly];
  if(!hooks.active())return;
  const panel=modal('<h2>AI 학습 코치</h2><p class="sub">'+esc((subject||'전체 과목')+' · '+(range[0]||'처음')+' ~ '+range[1]+' · 오답 '+rows.length+'문항')+'</p>'+
    (audit.matched?'<p class="sub" data-audit>'+esc(auditNote(audit))+'</p>':
      '<details class="record-audit" data-audit open><summary>'+esc(auditNote(audit))+'</summary>'+
      '<p class="sub">차이가 나는 문항은 자동으로 복원하지 않아요. 현재 오답만 코치에게 전달하고 과거 건수는 따로 표시해요.</p>'+
      mismatches.slice(0,12).map(r=>'<p>'+esc((r.exam||r.subject)+' '+r.number+'번 · '+r.reason)+'</p>').join('')+
      (mismatches.length>12?'<small>나머지 '+(mismatches.length-12)+'건은 내보내기 자료에 포함돼요.</small>':'')+'</details>')+
    '<p class="sub">요청문에는 해당 기간의 오답 원문, 선택 기록과 목표 시험이 포함됩니다. 직접 저장해 ChatGPT에 전달하면 받은 계획을 아래에서 가져올 수 있습니다.</p>'+
    '<div class="row"><button data-export="json">학습 자료 JSON</button><button data-export="txt">ChatGPT 요청문 TXT</button></div>'+
    '<label>복습 계획 JSON<textarea data-plan placeholder="ChatGPT가 작성한 계획을 붙여넣으세요"></textarea></label>'+
    '<div class="row"><button data-pick>파일 선택</button><button data-import>계획 가져오기</button></div><p role="status"></p>'+
    '<h3>학습 계획</h3><label>복습일<input type="date" data-date value="'+studyDay(new Date())+'"></label><div data-tasks></div>',
    {isDirty:()=>Boolean(panel.querySelector('[data-plan]').value.trim())});
  const el=name=>panel.querySelector(name),status=el('[role=status]'),input=el('[data-plan]'),list=el('[data-tasks]'),date=el('[data-date]');
  let report,shown=[];
  function questionLinks(refs){
    return refs.map(r=>'<span class="row"><span>'+esc(r.doc.title)+' '+r.question.number+'번</span><button data-wrong="'+esc(r.id)+'">오답 기록</button><button data-note="'+esc(r.id)+'">해설</button></span>').join('');
  }
  async function draw(){
    const current=await state();
    if(!panel.isConnected)return;
    const today=studyDay(new Date());
    shown=(current.studyNotes||[]).filter(n=>!n.hiddenAt&&n.kind==='reviewPlan'&&n.coach&&
      (n.coach.type!=='paper'||papers.has(n.coach.paperRef))&&
      (subject?(!n.subjects?.length||n.subjects.includes(subject)):true)&&
      (n.coach.day===date.value||date.value===today&&!n.coach.completedAt&&n.coach.day<today)).sort((a,b)=>a.coach.day.localeCompare(b.coach.day)||a.title.localeCompare(b.title));
    list.innerHTML=shown.map((task,i)=>{
      const refs=task.questionIds.map(id=>index.byId.get(id)).filter(Boolean),paper=papers.get(task.coach.paperRef);
      return '<article class="item"><small>'+esc(coachKinds[task.coach.type]+' · '+task.coach.day)+'</small><h4>'+esc(task.title)+'</h4><p>'+esc(task.body)+'</p>'+
        '<label><input type="checkbox" data-done="'+i+'" '+(task.coach.completedAt?'checked':'')+'> 복습 완료</label>'+
        '<div class="row">'+questionLinks(refs)+
        (paper?'<button data-paper="'+i+'">'+esc(paper.title)+' · 추천 시험지 열기</button>':'')+
        (refs.length?'<button data-print="'+i+'">복습 A4 출력</button>':'')+'</div></article>';
    }).join('')||'<p class="sub">이 날짜에 등록된 할 일이 없습니다.</p>';
    const legacy=(current.studyNotes||[]).filter(n=>n.kind==='reviewPlan'&&!n.hiddenAt&&!n.coach&&(!subject||!n.subjects?.length||n.subjects.includes(subject)));
    if(legacy.length)list.insertAdjacentHTML('beforeend','<details><summary>날짜 미지정 복습 계획 '+legacy.length+'개</summary>'+legacy.map(n=>
      '<h4>'+esc(n.title)+'</h4><p>'+esc(n.body)+'</p>'+questionLinks(n.questionIds.map(id=>index.byId.get(id)).filter(Boolean))).join('')+'</details>');
  }
  date.onchange=guard(draw);
  for(const b of panel.querySelectorAll('[data-export]'))b.onclick=guard(async()=>{
    b.disabled=true;
    try{
      report??=await coachExport(s,resources,papers,rows,subject,range,audit);
      if(!panel.isConnected)return;
      const json=b.dataset.export==='json';
      download(new Blob([json?JSON.stringify(report,null,2):coachPrompt(report)],{type:json?'application/json':'text/plain;charset=utf-8'}),'Yu-study-coach-'+range[1]+'.'+b.dataset.export);
      status.textContent=report.questions.length+'문항의 학습 자료를 내보냈습니다.';
    }finally{b.disabled=false}
  });
  el('[data-pick]').onclick=guard(async()=>{
    const [file]=await pick('.json,application/json');if(!file)return;
    if(file.size>1500000)throw Error('복습 계획 JSON의 크기를 확인하세요.');
    input.value=await file.text();status.textContent=file.name;
  });
  el('[data-import]').onclick=guard(async e=>{
    const button=e.currentTarget;button.disabled=true;
    try{
      const tasks=parseCoachPlan(input.value,index.byId,papers),at=new Date().toISOString(),prepared=[];
      for(const item of tasks){
        const id=await hash(new Blob([JSON.stringify(item)]));
        const linked=item.questionIds.map(id=>index.byId.get(id).doc.subject);
        if(item.coach.paperRef)linked.push(papers.get(item.coach.paperRef).subject);
        prepared.push({...item,id,revision:id,parents:[],created:at,updated:at,origin:'ChatGPT',subjects:[...new Set(linked)]});
      }
      const proofs=tasks.some(n=>n.coach.paperRef)?await proofKeys():null;
      let added=0;
      await change(current=>{
        const live=notebookIndex(current),livePapers=proofs&&availablePapers(current,resourceIndex(current,proofs));
        const saved=current.studyNotes??=[],ids=new Set(saved.map(n=>n.id));
        for(const n of prepared){
          if(ids.has(n.id))continue;
          if(n.questionIds.some(id=>!live.byId.has(id)))throw Error('오답 기록이 바뀌었습니다. 코치를 다시 여세요.');
          if(n.coach.paperRef&&!livePapers.has(n.coach.paperRef))throw Error('추천 시험지의 등록 상태가 바뀌었습니다.');
          saved.push(n);ids.add(n.id);added++;
        }
      });
      input.value='';date.value=tasks[0].coach.day;
      status.textContent=added+'개 저장 · 기존 '+(tasks.length-added)+'개';await draw();
    }catch(error){status.textContent=error.message}finally{button.disabled=false}
  });
  list.onchange=guard(async e=>{
    const box=e.target.closest('[data-done]');if(!box)return;
    const task=shown[Number(box.dataset.done)],target=box.checked;box.disabled=true;
    try{await change(current=>{
      const entry=current.studyNotes?.find(n=>n.id===task.id&&!n.hiddenAt);
      if(!entry||entry.revision!==task.revision)throw Error('다른 창에서 계획을 변경했습니다. 다시 확인하세요.');
      const at=new Date().toISOString();entry.parents=[...new Set([...(entry.parents||[]),entry.revision])];
      entry.revision=crypto.randomUUID();entry.updated=at;
      if(target)entry.coach.completedAt=at;else delete entry.coach.completedAt;
    })}finally{await draw()}
  });
  list.onclick=guard(async e=>{
    const b=e.target.closest('button');if(!b||!mayLeaveModal())return;
    if(b.dataset.wrong){
      const {openDetail}=await import('./notebook-detail.js');
      return openDetail(s,index,index.byId.get(b.dataset.wrong),{refresh:hooks.refresh,openOriginal:(id,n,anchor,page)=>hooks.openReader(id,anchor,n,page)});
    }
    if(b.dataset.note){
      const r=index.byId.get(b.dataset.note);
      const {showResource}=await import('./resource-ui.js');return showResource(r.doc,'notes',hooks.openReader,r.question.number);
    }
    if(b.dataset.print!==undefined){
      const task=shown[Number(b.dataset.print)],refs=task.questionIds.map(id=>index.byId.get(id)).filter(Boolean);
      const {openPrint}=await import('./print-ui.js');return openPrint(s,refs,{themeIds:[]},{title:task.title,resources});
    }
    if(b.dataset.paper!==undefined){
      const fresh=await state(),catalog=await resourcesFor(fresh);
      const doc=availablePapers(fresh,catalog).get(shown[Number(b.dataset.paper)].coach.paperRef);
      if(!doc)throw Error('현재 자료실에서 이 시험지를 찾을 수 없습니다.');
      if(doc.bankOnly&&!doc.hash){
        const {showResource}=await import('./resource-ui.js');return showResource(doc,'notes',hooks.openReader);
      }
      const id=doc.bankOnly?await registerBankPaper(catalog.paperFor(doc)):doc.id;
      panel.closest('dialog').close();return hooks.openReader(id);
    }
  });
  await draw();
}
