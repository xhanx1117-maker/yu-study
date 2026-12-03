import {openZip} from './archive-zip.js';
import {change,digestBytes,exclusive,get,state} from './db.js';
import {bankHashes,checkCatalog,checkQuestions,mergeCatalog} from './official-model.js';
import {registerCatalogDocuments} from './official-bank.js';
import {proofKeys} from './resource-store.js';
import {resourceIndex} from './study-resources.js';
import {replacementKeys} from './personal-model.js';
import {parseResponse} from './study-exchange.js';
import {validDay} from './study-events.js';

const sha=/^[a-f0-9]{64}$/;
const source=s=>typeof s==='string'&&s.length<=1500&&/^https?:\/\//.test(s);
const scalarAnswer=s=>/^[1-5](?:,[1-5])*$/.test(s);
const text=s=>typeof s==='string'&&Boolean(s.trim());
const coordinates=r=>r&&Number.isInteger(r.page)&&r.page>0&&r.page<=1000&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.000001&&r.y+r.h<=1.000001;
const trimRegions=rs=>rs.map(({page,x,y,w,h})=>({page,x,y,w,h}));

function verifyQuestion(p,q){
  if(!['공개 정답','사이트 수록 정답','검토 필요','미확보'].includes(q.status)||!Array.isArray(q.originalRegions)||q.originalRegions.length>12||!q.originalRegions.every(coordinates))throw Error('PSAT 문항 원본 위치·정답 상태 오류');
  if(q.siteAnswer&&!scalarAnswer(q.siteAnswer)||q.officialAnswer&&!scalarAnswer(q.officialAnswer))throw Error('PSAT 원본 정답 범위 오류');
  const conflict=q.siteAnswer&&q.officialAnswer&&q.siteAnswer!==q.officialAnswer;
  const expected=conflict?'검토 필요':q.officialAnswer?'공개 정답':q.siteAnswer?'사이트 수록 정답':'미확보';
  if(q.status!==expected||q.answer!==(conflict?'':q.officialAnswer||q.siteAnswer||'')||
    q.officialAnswer&&(!(p.answerHash||p.officialEvidenceHash)||!(source(p.finalSourceUrl)||text(p.finalSourceRecord))))throw Error(p.title+' '+q.number+'번 정답 출처·대조 상태 불일치');
}

function checkedNote(p,q,item){
  if(!q||!q.answer||item?.questionIds?.[0]!==q.id||item.sourceFileHash!==p.pdfHash||
    item.sourceContentHash!==p.contentHash||item.answer!==q.answer||item.stage!=='검증 완료'||
    !validDay(item.checkedAt)||!item.originalReviewed||!text(item.takeaway)||item.takeaway.length>1500||
    !item.sources?.length||!Array.isArray(item.originalRegions)||!item.originalRegions.length||
    item.originalRegions.length>12||!item.originalRegions.every(coordinates)||
    !Array.isArray(item.originalChoices)||item.originalChoices.length!==5||!item.originalChoices.every(v=>text(v)&&v.length<=10000)||
    !Array.isArray(item.options)||item.options.length!==5||item.options.some(o=>!['O','X'].includes(o?.ox)))throw Error('문항 ID·정답·원본·선지 검증 확인 필요');
  const [base]=parseResponse(JSON.stringify({format:'yu-study-response',version:1,items:[item]}),
    [{id:q.id,parts:q.parts,answer:q.answer,answerStatus:q.status,choiceNumbers:[1,2,3,4,5]}]);
  if(base.kind!=='explanation')throw Error('개인 해설 유형만 등록할 수 있습니다.');
  return {...base,id:'psat-explanation-'+q.id,personalExplanation:true,origin:'개인 학습 해설',officialIds:[q.id],subjects:['국어'],
    originalChoices:[...item.originalChoices],sourceFileHash:p.pdfHash,originalRegions:trimRegions(item.originalRegions),checkedAt:item.checkedAt,takeaway:item.takeaway,verified:false};
}

export async function readPsatPackage(file){
  const entries=await openZip(file),byPath=new Map(entries.map(e=>[e.path,e])),index=byPath.get('psat.json');
  if(!index)return null;
  if(entries.length!==byPath.size||entries.length>800||index.error||index.size>2*1024*1024)throw Error('PSAT ZIP 목차가 손상되었습니다.');
  const data=JSON.parse(await (await index.blob('application/json')).text());
  if(data.format!=='yu-study-psat-verbal'||data.version!==1||!data.papers?.length||data.papers.length>100)throw Error('지원하지 않는 PSAT 언어논리 패키지입니다.');
  const papers=checkCatalog(data.papers),files=new Map(),questions=new Map(),notes=new Map(),issues=[];
  let bytesRead=0;
  async function asset(key,type){
    if(files.has(key))return files.get(key);
    const e=byPath.get('assets/'+key);
    if(!sha.test(key)||!e||e.error||e.size>64*1024*1024||(bytesRead+=e.size)>240*1024*1024)throw Error('PSAT 원본 파일 크기·경로를 확인하세요.');
    const bytes=await (await e.blob(type)).arrayBuffer();
    if(await digestBytes(bytes)!==key)throw Error('PSAT 원본 해시 불일치');
    if(type==='application/pdf'&&!new TextDecoder().decode(new Uint8Array(bytes,0,Math.min(1024,bytes.byteLength))).includes('%PDF-'))throw Error('PSAT 원본 PDF 형식 오류');
    const blob=new Blob([bytes],{type});files.set(key,blob);return blob;
  }
  for(const p of papers){
    if(p.track!=='psat-verbal'||p.section!=='언어논리'||p.subject!=='국어'||!['7급 PSAT','민경채 PSAT'].includes(p.exam)||
      !p.pdfHash||p.count!==p.available||!source(p.sourceUrl)||!source(p.answerSourceUrl)||!text(p.form))throw Error('언어논리 시험의 과목·책형·출처를 확인하세요.');
    await asset(p.pdfHash,'application/pdf');
    if(p.answerHash)await asset(p.answerHash,'application/pdf');
    if(p.officialEvidenceHash)await asset(p.officialEvidenceHash,'application/octet-stream');
    const rows=checkQuestions(p,JSON.parse(await (await asset(p.contentHash,'application/json')).text()));
    const map=new Map(rows.map(q=>[q.number,q]));
    for(const q of rows){verifyQuestion(p,q);if(!q.answer)issues.push(p.title+' '+q.number+'번 · '+q.status)}
    questions.set(p.id,rows);
    const entry=byPath.get('notes/'+p.id+'.json');
    if(!entry)continue;
    if(entry.error||entry.size>8*1024*1024)throw Error('PSAT 해설 파일 크기·경로 오류');
    const items=JSON.parse(await (await entry.blob('application/json')).text());
    if(!Array.isArray(items)||items.length>p.count)throw Error('PSAT 해설 개수 오류');
    const seen=new Set();
    for(const item of items){
      if(seen.has(item?.number))throw Error('PSAT 해설 문항 중복');
      seen.add(item?.number);
      try{
        const question=map.get(item?.number),note=checkedNote(p,question,item);
        notes.set(note.id,note);
        question.reviewedRegions=note.originalRegions;
      }
      catch(e){issues.push(p.title+' '+item?.number+'번 · '+e.message)}
    }
  }
  return {papers,questions,files,notes,issues};
}

function review(plan,s,proofs){
  const existing=new Map((s.officialPapers||[]).map(p=>[p.id,p])),issues=[...plan.issues];
  const compatible=plan.papers.filter(p=>{
    try{mergeCatalog(existing.has(p.id)?[existing.get(p.id)]:[],[p]);return true}
    catch(error){issues.push(p.title+' · '+error.message);return false}
  });
  const papers=mergeCatalog(s.officialPapers||[],compatible);
  const index=resourceIndex({...s,officialPapers:papers},proofs);
  const canonical=replacementKeys(s,index),taken=new Set(),registered=new Set();
  for(const n of s.studyNotes||[]){
    registered.add(n.id);
    if(n.kind==='explanation')for(const id of [...(n.officialIds||[]),...(n.questionIds||[])])taken.add(canonical(id));
  }
  const notes=[];
  const admitted=compatible.filter(p=>{
    if(index.trashedPapers.has(p.id)){issues.push(p.title+' · 휴지통에 있는 시험지');return false}
    if(!index.originalFor(p)&&s.documents.some(d=>d.hash===p.pdfHash&&index.holds.has(d.id))){
      issues.push(p.title+' · 같은 PDF의 기존 시험·책형 정보 확인 필요');return false;
    }
    const alternate=(s.officialPapers||[]).find(old=>old.id!==p.id&&old.pdfHash===p.pdfHash&&old.year===p.year&&old.form===p.form&&old.subject===p.subject);
    if(alternate){issues.push(p.title+' · 같은 원본의 기존 문제은행 ID 확인 필요');return false}
    return true;
  });
  const allowed=new Set(admitted.map(p=>p.id));
  for(const n of plan.notes.values()){
    const [paperId,number]=n.questionIds[0].split('-Q');
    if(!allowed.has(paperId)||registered.has(n.id))continue;
    if(taken.has(n.questionIds[0])||index.notesFor(index.byPaper.get(paperId)).has(Number(number))){
      issues.push(n.questionIds[0]+' · 기존 해설 보존');continue;
    }
    notes.push(n);
  }
  const rows=admitted.flatMap(p=>plan.questions.get(p.id));
  return {admitted,notes,issues,added:admitted.filter(p=>!existing.has(p.id)).length,existing:admitted.filter(p=>existing.has(p.id)).length,
    answers:rows.filter(q=>q.answer).length,official:rows.filter(q=>q.status==='공개 정답').length,newNotes:notes.length,
    existingNotes:[...plan.notes.values()].filter(n=>registered.has(n.id)).length};
}

export async function previewPsat(plan){
  const [s,proofs]=await Promise.all([state(),proofKeys()]);
  const result=review(plan,s,proofs),originals=new Set(result.admitted.flatMap(p=>[p.pdfHash,p.answerHash]).filter(Boolean));
  const stored=await Promise.all([...originals].map(key=>get('files',key)));
  return {...result,newPdfs:stored.filter(v=>!v).length,duplicatePdfs:stored.filter(Boolean).length};
}

export async function applyPsat(plan){
  return exclusive(async()=>{
    const proofs=await proofKeys(),assets=[];let result;
    await change(s=>{
      result=review(plan,s,proofs);
      for(const key of new Set(result.admitted.flatMap(bankHashes)))assets.push([key,plan.files.get(key)]);
      s.officialPapers=mergeCatalog(s.officialPapers||[],result.admitted);
      registerCatalogDocuments(s,result.admitted,proofs,plan.questions);
      const at=new Date().toISOString();
      (s.studyNotes??=[]).push(...result.notes.map(n=>({...n,created:at,updated:at,revision:n.id,parents:[]})));
    },assets);
    return result;
  });
}

export async function showPsatPreview(plan,done){
  const {modal,esc,guard,notice}=await import('./ui.js');
  const r=await previewPsat(plan);
  const panel=modal('<h2>PSAT 언어논리 가져오기</h2><p>신규 시험 '+r.added+'회 · 기존 '+r.existing+'회</p>'+
    '<p>신규 PDF '+r.newPdfs+'개 · 중복 PDF '+r.duplicatePdfs+'개</p><p>연결 가능한 정답 '+r.answers+'문항 · 공식 최종 대조 '+r.official+'문항</p>'+
    '<p>신규 개인 해설 '+r.newNotes+'문항 · 이미 등록 '+r.existingNotes+'문항 · 확인 필요 '+r.issues.length+'건</p>'+
    (r.issues.length?'<details><summary>확인할 항목</summary>'+r.issues.map(v=>'<p>'+esc(v)+'</p>').join('')+'</details>':'')+
    '<button id="psat-apply" class="primary">확인한 자료 등록</button>');
  panel.querySelector('#psat-apply').onclick=guard(async e=>{
    e.currentTarget.disabled=true;try{const v=await applyPsat(plan);await done(v);notice('PSAT 신규 시험 '+v.added+'회 · 신규 해설 '+v.newNotes+'문항 · 확인 필요 '+v.issues.length+'건')}
    catch(error){panel.querySelector('#psat-apply').disabled=false;throw error}
  });
}
