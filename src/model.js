import {checkExamList} from './exam-list.js';
import {validPace} from './pace-model.js';
import {validateStudyModes} from './analysis-policy.js';
import {validDuration} from './mark-details.js';
import {validatePractice} from './practice-paper.js';
import {checkDrill} from './drill-pack.js';
import {effectiveQuestion,guideCatalog,b5ById} from './b5-types.js';
import {validateLessons} from './practice-lessons.js';
import {checkPracticeVersions,practiceId} from './practice-versions.js';
import {checkRemovedRounds} from './paper-rounds.js';
import {recordAdded,recordWithdrawn} from './study-events.js';
import {checkLibraryCards} from './library-cards.js';
import {checkCatalog} from './official-model.js';
import {validateCollections} from './collection-archive.js';
import {checkWorksheets} from './worksheet-model.js';
import {checkTrainingRemovals} from './training-removal.js';
import {checkNotes} from './study-exchange.js';
import {validateOutputs} from './output-log.js';
import {validateTags} from './topic-model.js';
import {currentProfile} from './project-context.js';
import {checkRetirements} from './personal-sync.js';
import {validateNextPreferences} from './next-paper-preferences.js';
import {checkRules} from './question-scope.js';
import {validateReflections} from './answer-reflection.js';
import {validateBookletPreferences} from './booklet-preferences.js';
import {validatePaperStudy} from './paper-study-model.js';
import {checkBookletPairs} from './booklet-catalog.js';
export const subjects=[...currentProfile().subjects];
export function initial(){return {version:1,documents:[],questions:[],events:[],reviews:[],sessions:[],books:[],examTypes:['국가직 9급','지방직 9급','국가직 7급','지방직 7급','서울시','기타'],lastBackup:null}}
export function themes(seed){
 if(seed.schemaVersion!==1||!Array.isArray(seed.books))throw Error('목차 형식을 확인하세요.');
 const seen=new Set(),rows=[];
 function id(node){if(!node||typeof node.id!=='string'||!node.id||seen.has(node.id)||typeof node.title!=='string')throw Error('목차 ID 또는 이름이 잘못되었습니다.');seen.add(node.id)}
 for(const book of seed.books){id(book);if(!subjects.includes(book.subject))throw Error('과목을 확인하세요.');
 function sequence(items,childNumber){
   const value=t=>{const m=String(t.number??'').normalize('NFKC').match(/\d+/);return m?Number(m[0]):childNumber?.(t)??Infinity};
   return [...(items||[])].sort((a,b)=>{const x=value(a),y=value(b);return x===y?0:x-y});
 }
 const firstTheme=ch=>Math.min(...(ch.themes||[]).map(t=>Number(String(t.number||'').match(/\d+/)?.[0])||Infinity));
 function add(nodes,path,enabled=true,ancestry={}){for(const t of sequence(nodes)){id(t);rows.push({...t,book:book.id,subject:book.subject,...ancestry,path:[book.title,...path].join(' › '),enabled:enabled&&t.classificationEnabled!==false})}}
 add(book.themes,[]);add(book.referenceSections,['수시참고'],false);
 for(const part of sequence(book.parts,p=>Math.min(...(p.chapters||[]).map(firstTheme)))){id(part);for(const ch of sequence(part.chapters,firstTheme)){id(ch);add(ch.themes,[part.title,ch.title],true,{partId:part.id,partTitle:part.title,chapterId:ch.id,chapterTitle:ch.title})}}
 }return seed.guide?guideCatalog(rows):rows
}
export function record(s,doc,session,numbers,date=new Date().toISOString()){
 const selected=new Set(numbers);
 const existing=new Set(),questions=new Map(s.questions.filter(q=>q.doc===doc.id).map(q=>[q.id,q]));
 if([...selected].some(n=>!Number.isInteger(n)||n<1||n>doc.count))throw Error('문항 범위를 확인하세요.');
 s.events=s.events.filter(e=>{
   if(e.session!==session)return true;
   if(!selected.has(e.number)){recordWithdrawn(s,e);return false}
   existing.add(e.q);return true;
 });
 for(const number of selected){const id=doc.id+'#'+number;
 let q=questions.get(id);if(!q){const tag=doc.officialPaperId&&s.bankTags?.find(t=>t.id===doc.officialPaperId+'-Q'+number);
 q=effectiveQuestion(doc,number,{id,doc:doc.id,number,regions:[],theme:tag?.theme||null,secondary:[...(tag?.secondary||[])],status:'미복습',memo:''});s.questions.push(q)}
 if(!existing.has(id)){const event={id:session+'#'+number,q:id,session,number,date,instance:crypto.randomUUID()};s.events.push(event);if(['숙지 완료','이해 완료','부분 이해'].includes(q.status))q.status='복습 필요';recordAdded(s,event)}
 }}
export function stats(s){const count=new Map();for(const e of s.events)count.set(e.q,(count.get(e.q)||0)+1);return count}
export function infer(name){return {subject:subjects.find(x=>name.includes(x))||'미분류',year:name.match(/(?:19|20)\d{2}/)?.[0]||'',exam:name.match(/(?:국가직|지방직)\s*[79]급|서울시/)?.[0].replace(/(직)\s*/,'$1 ')||''}}
export function classify(s,data){if(data?.version!==1||!Array.isArray(data.results))throw Error('version 1 및 results 배열이 필요합니다.');
 const all=themes({schemaVersion:1,books:s.books,guide:true}),seen=new Set();
 for(const r of data.results){const q=s.questions.find(x=>x.id===r.questionId);if(!q||seen.has(q.id)||!Array.isArray(r.secondaryThemeIds)||typeof r.reason!=='string'||typeof r.needsReview!=='boolean'||!Number.isFinite(r.confidence)||r.confidence<0||r.confidence>1)throw Error('분류 결과 형식 또는 문항 ID 오류');
 seen.add(q.id);const subject=s.documents.find(d=>d.id===q.doc)?.subject;const ids=[...(r.primaryThemeId===null?[]:[r.primaryThemeId]),...r.secondaryThemeIds];if(new Set(ids).size!==ids.length||ids.some(id=>!all.find(t=>t.id===id&&t.enabled&&t.subject===subject)))throw Error('문항 과목과 테마 ID를 확인하세요.');
 }return data.results}
export function validate(s){if(s?.version!==1)throw Error('지원하지 않는 백업 버전');
  checkExamList(s.targetExam);
  if(s.studyModes!==undefined)validateStudyModes(s.studyModes);
  if(s.nextPaperPreferences!==undefined)validateNextPreferences(s.nextPaperPreferences);
  if(s.questionPreferences!==undefined)checkRules(s.questionPreferences);
  if(s.answerReflections!==undefined)validateReflections(s.answerReflections);
  if(s.paceTargets!==undefined&&(!s.paceTargets||typeof s.paceTargets!=='object'||Array.isArray(s.paceTargets)||
    Object.entries(s.paceTargets).some(([name,n])=>!['국어','영어','행정법','행정학'].includes(name)||!Number.isInteger(n)||n<1||n>120)))throw Error('과목별 목표 시간을 확인하세요.');
  if(s.bookletPreferences!==undefined)validateBookletPreferences(s.bookletPreferences);
  validatePaperStudy(s);
  if(s.verifiedBookletPairs!==undefined)checkBookletPairs(s.verifiedBookletPairs);
 if(s.personalRetirements!==undefined)checkRetirements(s.personalRetirements);
 if(s.officialPapers!==undefined)checkCatalog(s.officialPapers);
 if(s.libraryCards!==undefined)checkLibraryCards(s.libraryCards);
 if(s.studyNotes!==undefined)checkNotes(s.studyNotes);
 if(s.bankTags!==undefined)validateTags(s);
 if(s.outputLog!==undefined)validateOutputs(s.outputLog);
 for(const k of ['documents','questions','events','sessions','reviews','books']){if(!Array.isArray(s[k])||new Set(s[k].map(x=>x.id)).size!==s[k].length||s[k].some(x=>!x.id))throw Error('백업 ID 오류')}
 checkRemovedRounds(s);
 if(!Array.isArray(s.examTypes)||s.examTypes.some(x=>typeof x!=='string'))throw Error('시험 종류 오류');
 const ts=new Set(themes({schemaVersion:1,books:s.books,guide:true}).map(t=>t.id));
 for(const d of s.documents)if(d.linkEvidence!==undefined&&(!Array.isArray(d.linkEvidence)||d.linkEvidence.some(e=>
   !e||!/^[a-f0-9]{64}$/.test(e.paper)||!subjects.includes(e.subject)||!['정답지','해설지'].includes(e.kind)||typeof e.allow!=='boolean'||
   ['exam','grade','year','form','sourceForm','cohort','schedule','recruitmentYear','role','reason'].some(k=>typeof e[k]!=='string'))))throw Error('자료 연결 정보 형식 오류');
 const docs=new Map(s.documents.map(d=>[d.id,d])),qs=new Map(s.questions.map(q=>[q.id,q])),sessions=new Map(s.sessions.map(a=>[a.id,a.doc]));
 const doc=id=>docs.get(id),q=id=>qs.get(id);
 if(s.worksheets!==undefined)checkWorksheets(s.worksheets,docs);
 if(s.sessions.some(a=>!validPace(a.grading?.pace,a.grading?.total))||(s.worksheets||[]).some(w=>w.attempts.some(a=>!validPace(a.pace,w.refs.length))))throw Error('문항별 풀이 시간 기록을 확인하세요.');
 if(s.removedTraining!==undefined)checkTrainingRemovals(s.removedTraining);
 validateCollections(s);
 for(const d of s.documents)if(d.practicePaper!==undefined){
   const p=validatePractice(d.practicePaper);
   if(d.id!==practiceId(p,d.hash,d.practiceHash)||d.subject!==p.subject||d.type!=='모의고사'||d.count!==25||d.officialPaperId||
      !/^[a-f0-9]{64}$/.test(d.practiceHash))throw Error('창작 모의고사 원본과 회차 연결을 확인하세요.');
 }
 for(const d of s.documents)if(d.generatedItem?.drill){
   const item=d.generatedItem;
   if(d.count!==1||d.type!=='모의고사'||d.practicePaper||d.officialPaperId)throw Error('약점 훈련 문항 연결 오류');
   checkDrill({...item,id:item.noteId,subjects:[d.subject],kind:'mockQuestion',body:item.prompt},true);
 }
 for(const d of s.documents)validateLessons(d);
 checkPracticeVersions(s.documents);
 for(const d of s.documents)if(!/^[a-f0-9]{64}$/.test(d.hash)||!Number.isInteger(d.count)||d.count<1||d.count>300)throw Error('자료 정보 오류');
 for(const a of s.sessions)if(!doc(a.doc)||!validDuration(a.grading?.minutes))throw Error('풀이 회차 오류');
 for(const x of s.questions){if(!doc(x.doc)||!Array.isArray(x.regions)||!Array.isArray(x.secondary)||[x.theme,...x.secondary].filter(Boolean).some(id=>!ts.has(id)))throw Error('문항 연결 오류');
 if((x.guideOverride!==undefined&&typeof x.guideOverride!=='boolean')||[x.theme,...x.secondary].some(id=>b5ById.has(id)&&b5ById.get(id).subject!==doc(x.doc).subject))throw Error('풀이법 유형 과목을 확인하세요.');
 for(const r of x.regions)if(!Number.isInteger(r.page)||r.page<1||![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>1.00001||r.y+r.h>1.00001)throw Error('문항 좌표 오류')}
 for(const e of s.events)if(!q(e.q)||sessions.get(e.session)!==q(e.q).doc)throw Error('오답 연결 오류');
 for(const r of s.reviews)if(!q(r.q))throw Error('복습 연결 오류');
 if(s.purgedAttempts!==undefined&&(!Array.isArray(s.purgedAttempts)||s.purgedAttempts.some(k=>typeof k!=='string')))throw Error('영구 삭제 이력 형식 오류');
 if(s.mistakeChanges!==undefined){
   if(!s.mistakeChanges||typeof s.mistakeChanges!=='object'||Array.isArray(s.mistakeChanges))throw Error('오답 휴지통 병합 이력 형식 오류');
   for(const [k,v] of Object.entries(s.mistakeChanges)){
     const id=JSON.parse(k);
     if(!Array.isArray(id)||id.length!==3||id.some(x=>typeof x!=='string')||!v||!['active','trash','purged'].includes(v.state)||typeof v.revision!=='string'||!Array.isArray(v.parents)||typeof v.batch!=='string'||!Number.isFinite(Date.parse(v.date)))throw Error('오답 휴지통 변경 이력 오류');
   }
 }
 if(s.removedMistakes!==undefined){
   if(!Array.isArray(s.removedMistakes))throw Error('오답 휴지통 형식 오류');
   for(const batch of s.removedMistakes){
     if(!batch.id||!Array.isArray(batch.events))throw Error('오답 휴지통 항목 오류');
     for(const event of batch.events)if(!event.id||!q(event.q)||sessions.get(event.session)!==q(event.q).doc)throw Error('오답 휴지통 연결 오류');
   }
 }
 return s}
