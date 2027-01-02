// A practice item is always an original, numbered question. The guide links
// attached to individual options are deliberately not an input to this index.
import {practiceInkSource} from './ink-records.js';
import {identity,gradeOf,publishedExtraSitting} from './exam-identity.js';
import {extraTopic} from './extra-topic-keys.js';
import {materialKind} from './materials.js';
import {yearInfo} from './collection-model.js';
import {covers} from './subject-grading.js';
import {questionSignature,splitLocalChoices} from './library-question-duplicates.js';
import {displayedAnswer,answerWarnings} from './explanation-presentation.js';

export const practiceSubjects=['행정법','행정학'];
const compare=new Intl.Collator('ko',{numeric:true}).compare;
const unique=values=>[...new Set(values)];
export const cleanSearch=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\s·\-()]/gu,'');
const byYear=(a,b)=>compare(b.year,a.year)||compare(b.day,a.day)||compare(a.agency,b.agency)||
  compare(b.grade,a.grade)||compare(a.title,b.title)||compare(a.form,b.form)||a.number-b.number||compare(a.key,b.key);
const empty='미풀이';

export function practiceSources(s,resources,subject){
  const list=[];
  if(!practiceSubjects.includes(subject))return list;
  for(const doc of [...s.documents,...resources.virtual]){
    if(doc.deleted||doc.generatedItem||doc.practicePaper||doc.type==='모의고사'||doc.subject!==subject||
       materialKind(doc)!=='문제지'||!Number.isSafeInteger(doc.count)||doc.count<1)continue;
    const paper=resources.paperFor(doc),metadata=paper||doc,years=yearInfo(paper,doc);
    const year=years.examYear;
    if(years.conflict||!year||year<'2015'||year>'2026')continue;
    const exam=identity(metadata),extra=publishedExtraSitting(metadata);
    const grade=exam.grade||gradeOf(doc.grade||doc.exam)||gradeOf(doc.title)||'';
    const raw=extra||exam.exam||metadata.exam||'기타';
    const name=[metadata.sourceExam,metadata.title,doc.filename,doc.title].filter(Boolean).join(' ').normalize('NFC');
    const agency=/시도교육청|교육행정/.test(raw)?'시도교육청':/일반승진/.test(raw)?'일반승진':
      /전직시험/.test(raw)?'전직시험':/서울시연구직/u.test(name)?'서울시 연구직':raw;
    const sourceGrade=grade||(agency==='시도교육청'&&year>='2019'&&paper?.examId==='EXM-'+year+'-43'&&/제1회 지방직공무원 시험\(시도교육청\)/u.test(name)?'9급':'');
    const sitting=extra?'추가':/근로감독|산업안전/u.test(name)?'근로감독·산업안전':
      !['정규','2차'].includes(exam.schedule)&&exam.schedule||exam.round&&exam.round+'회'||'';
    const form=metadata.form||doc.form||'';
    const title=[year,agency,sourceGrade&&!agency.includes(sourceGrade)?sourceGrade:'',sitting].filter(Boolean).join(' ');
    const day=exam.date||metadata.examDate||'';
    list.push({doc,paper,year,day,agency,grade:sourceGrade,title,form,subject,sourceId:paper?.id||doc.id});
  }
  return list;
}

// Practice filters reflect the latest result. Keep worksheet serial numbers
// separate from original numbers, and never infer a pass from a blank draft.
export function practiceHistory(s,{includeBlankRuns=false,subject}={}){
  const relevant=subject&&new Set(s.documents?.filter(d=>d.subject===subject&&!d.deleted).map(d=>d.id));
  const results=new Map(),handled=new Set();
  let blankRuns=0;
  function put(key,state,when,choice=0,ink){
    const at=Date.parse(when)||0;
    if((results.get(key)?.at??-1)<=at)results.set(key,{state,at,choice,...(ink?{ink}:{})});
  }
  for(const session of s.sessions||[]){
    const g=session.grading;
    if(!g)continue;
    handled.add(session.id);
    const when=session.solvedAt||g.updated||session.date,wrong=new Set(g.wrong);
    // Some paper runs were marked in bulk for collecting the entire paper.
    // Make these optional for practice only. No archive or score is modified.
    if(!includeBlankRuns&&(!relevant||relevant.has(session.doc))&&g.total>=20&&wrong.size===g.total&&
      !Object.values(g.details||{}).some(d=>d.choice||d.note||d.reason||d.uncertain)){
      blankRuns++;continue;
    }
    for(let i=1;i<=g.total;i++){
      const m=g.details?.[i];
      const state=wrong.has(i)||m?.state==='오답'?'오답':m?.uncertain?'△':m?.state==='정답'||g.confirmed?'정답':'';
      if(state)put(session.doc+'#'+i,state,when,m?.choice,{paper:session.id});
    }
  }
  for(const w of s.worksheets||[])for(const a of w.attempts){
    const wrong=new Set(a.wrong),flags=new Set(a.uncertain);
    for(const [i,r] of w.refs.entries()){
      const n=i+1;
      if(!covers(w,a,n))continue;
      const state=wrong.has(n)?'오답':flags.has(n)?'△':a.confirmed?'정답':'';
      if(state){
        const ink=practiceInkSource(w,a,n);
        put(r.doc+'#'+r.number,state,a.confirmedAt||a.updated||a.created,a.details?.[n]?.choice||ink?.mark.choice,ink);
      }
    }
  }
  const worksheetSessions=new Set((s.sessions||[]).filter(v=>v.worksheetId).map(v=>v.id));
  for(const e of s.events||[])if(!handled.has(e.session)&&!worksheetSessions.has(e.session))put(e.q,'오답',e.date);
  return {results,blankRuns};
}

// The same paper may be present as a catalog row, two locally scanned copies
// or permuted booklets. Require the full prompt, passage AND all choices.
// Different years with similar wording remain separately attributable.
function signature(row,src){
  const text=row.parts?.join(' ')||row.text||'';
  const sig=questionSignature({...row,text},row.crop?.question);
  if(!sig||/[\uE000-\uF8FF\uFFFD]|다음\s*(표|그림|도식|도표|그래프)/u.test(text))return '';
  const [shared,stem,passage,opts]=JSON.parse(sig);
  const compact=v=>v.normalize('NFC').replace(/\s/gu,'');
  const choices=opts.map(compact);
  if(new Set(choices).size!==choices.length||choices.some(c=>/위의?[①②③④⑤]|[①②③④⑤]번|[①②③④⑤]과/u.test(c)))return '';
  return JSON.stringify([src.subject,src.year,compact(shared),compact(stem),compact(passage),choices.slice().sort()]);
}

export function practiceAnswer(row){
  const notes=row.notes||[],q=row.answer||{};
  const {numbers,label}=displayedAnswer(q,notes);
  const answers=numbers.map(Number);
  // An explanation may carry a historical answer, but conflicting keys or
  // incomplete source reads are unsafe to use for automatic scoring.

  const blocked=row.warning||answerWarnings(q,notes,{screen:true})[0]||
    (q.status==='검토 필요'||/가답안|가안|잠정|검토 필요/.test(label)?'정답 확인 필요':'');
  return !blocked&&answers.every(n=>n>=1&&n<=5)?answers:[];
}

export function practiceEntry(row,src){
  const {number,parts=[],notes=[],text='',question}=row;
  const local=parts?.some(Boolean)?null:splitLocalChoices(text);
  const opts=local?local.choices:parts.slice(3).filter(Boolean);
  const choices=opts.length||notes.find(n=>n.originalChoices?.length)?.originalChoices.length||
    notes.find(n=>n.options?.length>=4)?.options.length||0;
  const line=(local?local.body:parts[1]||parts[0]||parts[2]||text).replace(/\s+/gu,' ').trim();
  const stem=local||!parts.length?line.replace(new RegExp('^(?:행정[법학]\\([^)]*\\)\\s+\\d+\\s*-\\s*\\d+\\s+)?(?:문\\s*)?'+number+'\\.(?!\\d)\\s*'),''):line;
  const answers=practiceAnswer(row);
  const size=choices===5||answers.includes(5)?5:choices===4?4:/국회|법원|서울시.*5지/.test(src.agency)?5:4;
  const ids=(row.topics||[]).filter(t=>t.subject===src.subject&&t.enabled!==false).map(t=>t.id);
  // A catalog-only text edition can still be read. It needs a local
  // booklet before a saved worksheet can refer to its source.
  const textOnly=!!(src.doc.bankOnly&&!src.paper?.pdfHash);
  const quality=(textOnly?-64:0)+(answers.length?32:0)+(notes.some(n=>n.options?.length>=4)?16:notes.length?8:0)+
    (ids.length?4:0)+(opts.length>=4?2:0)+(row.crop?1:0);
  const manual=!!(question?.editVersions?.theme||question?.editVersions?.secondary||question?.guideOverride||question?.themesBySubject);
  const additional=!manual&&!question?.classificationNeedsReview&&!ids.length&&extraTopic(src,number);
  if(additional)ids.push(additional);
  const key=src.doc.id+'#'+number,stable=src.sourceId+'#'+number;
  const distinct=signature(row,src);
  const raw=row.visual?'':opts.map((c,i)=>c.replace(new RegExp('^\\s*'+'①②③④⑤'[i]+'\\s*'), '').replace(/\s/gu,''));
  const verdict=answers.length&&raw.length>=4?JSON.stringify(answers.map(n=>raw[n-1]).sort()):'';
  return {...src,key,stable,number,ids,manual,quality,textOnly,stem:stem.slice(0,180),size,answers,
    primaryVerified:!!ids.length&&!additional&&!question?.classificationNeedsReview,
    search:cleanSearch([stem,parts?.join(' ')||text].join(' ')),distinct,verdict,
    content:src.paper?.contentHash||src.doc.hash||'',hasNotes:notes.some(n=>n.kind==='explanation'||n.body||n.options?.length)};
}

// A reset only affects this browser's practice list. It never rewrites a
// grade, wrong answer, previous attempt, ink page or recall schedule.
export function practiceIndex(items,history,reset){
  // Merge aliases before status filtering. The representative always owns its
  // own key and source. Never transfer a choice number to another booklet.
  const groups=new Map(),positions=new Map();
  for(const item of items){
    const literal=item.subject+'|'+item.stable;
    // An imported PDF and its text index can have different metadata
    // hashes. One physical question still owns a single writing surface.
    const sameFile=item.doc.hash&&[item.subject,item.year,item.doc.hash,item.textOnly?item.paper?.contentHash||'':'',item.form,item.number].join('|');
    const id=positions.get(literal)||positions.get(sameFile)||(item.distinct?'q|'+item.distinct:'p|'+literal);
    positions.set(literal,id);
    if(sameFile)positions.set(sameFile,id);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(item);
  }
  const rows=[];
  for(const copies of groups.values()){
    // Prefer the ordinary national or local booklet for truly identical
    // co-issued papers. Agency filters still expose each original source.
    const regular=v=>Number(v.agency==='국가직'||v.agency==='지방직');
    // A saved crop (the low bit) should not make a co-issued copy outrank
    // the main sitting when both have the same answers, explanation and text.
    copies.sort((a,b)=>Number(b.manual)-Number(a.manual)||(b.quality>>1)-(a.quality>>1)||
      regular(b)-regular(a)||b.quality-a.quality||byYear(a,b));
    const known=unique(copies.map(x=>x.verdict).filter(Boolean));
    // The same printed number in the same PDF must not have two keys.
    // Shuffled booklets are compared by answer text above, never by number.
    const byPaper=new Map();
    let disagreement=false;
    for(const row of copies){
      if(!row.doc.hash||row.textOnly||!row.answers.length)continue;
      const key=[row.doc.hash,row.number].join('|'),value=[...row.answers].sort().join(',');
      if(byPaper.has(key)&&byPaper.get(key)!==value)disagreement=true;
      byPaper.set(key,value);
    }
    const cutoff=copies.reduce((n,item)=>Math.max(n,reset?.rows?.[item.stable]||0),reset?.at||0);
    const latest=copies.map(item=>({item,result:history.results.get(item.key)})).filter(v=>v.result&&(!cutoff||v.result.at>cutoff))
      .sort((a,b)=>b.result.at-a.result.at)[0];
    for(const item of copies){
      item.status=latest?.result.state||empty;
      item.last=latest?.item.key===item.key?latest.result:undefined;
      item.conflict=disagreement||known.length>1;
      if(item.conflict)item.answers=[];
    }
    rows.push({...copies[0],copies});
  }
  rows.sort(byYear);
  return {rows,items,byKey:new Map(items.map(r=>[r.key,r])),byStable:new Map(items.map(r=>[r.stable,r])),
    years:unique(items.map(x=>x.year)).sort().reverse(),agencies:unique(items.map(x=>x.agency)).sort(compare),
    grades:unique(items.map(x=>x.grade).filter(Boolean)).sort(compare),blankRuns:history.blankRuns,...(reset?{reset}:{})};
}

export const newPracticeFilters=subject=>({subject,topics:[],query:'',from:'',to:'',agency:'',grade:'',related:false,status:'전체',order:'최신순',limit:25});
// Common exam wording, short forms and subheadings from the printed index.
// These are search aliases only, never a source of question classifications.
const aliases={
  행정법:{
    3:'법률유보 법률우위 의회유보',4:'관습법 불문법 조리',6:'비례원칙 평등원칙 부당결부금지 자기구속',
    10:'공법관계 사법관계 공법상 법률관계',12:'시효 기간',14:'위임명령 집행명령 포괄위임금지',
    15:'법령보충규칙 법령보충적 행정규칙 재량준칙',16:'기속행위 재량행위',17:'허가 하명 면제',19:'특허 인가 대리',
    21:'확인 공증 통지 수리',26:'행정행위 송달 도달',27:'선결문제',28:'존속력',29:'무효 취소사유 중대명백',
    31:'행정행위 직권취소',32:'조건 기한 부담 철회권',37:'행정절차법 공청회 입법예고 행정예고',
    38:'행정절차법 적용제외',39:'행정절차법 청문 사전통지 의견제출',40:'행정절차법',41:'행정절차법',
    43:'행정대집행법',44:'이행강제금 직접강제 강제징수',46:'행정벌',47:'과태료 질서위반행위규제법 행정벌',
    48:'과징금 공표 명단공개',50:'행정소송법 항고소송 당사자소송',51:'처분성 재결주의',52:'처분성',53:'처분성 당사자소송',
    54:'부작위위법확인소송',55:'개인적 공권',56:'원고적격',60:'행정심판전치주의',62:'가처분 집행부정지',
    64:'소의 변경 소송참가 처분사유 추가 변경',65:'사정판결 위법판단',66:'기판력 기속력 형성력 재처분',
    68:'행정심판법 재결 의무이행심판',69:'행정심판법 행정기본법',70:'행정심판법',
    71:'국가배상법 공무원 책임 구상권',72:'국가배상법 영조물 하자 책임',73:'국가배상법 이중배상금지',
    74:'공용침해',75:'토지수용 손실보상법 결과제거청구 국민권익위원회 고충민원 수용유사침해',
    76:'공공기관의 정보공개',77:'공공기관의 정보공개',78:'공공기관의 정보공개',79:'공공기관의 정보공개',80:'개인정보보호법',81:'개인정보보호법'
  },
  행정학:{
    6:'윌슨 정치행정이원론',7:'테일러 메이요',13:'주인대리인 거래비용',14:'니스카넨 오스트롬',15:'NPM',16:'거버넌스',
    18:'NPS',22:'NGO 비영리민간단체',26:'롤스',30:'공공재 공유재 비배제성',37:'윌슨 규제정치',39:'로위 Lowi 리플리 프랭클린',
    40:'공식 비공식 참여자',41:'엘리트 다원주의 무의사결정',42:'철의 삼각 정책공동체 이슈네트워크',50:'델파이 브레인스토밍 추세연장',
    51:'비용편익분석 비용효과분석',53:'사이먼',54:'린드블롬',55:'에치오니 드로어',58:'쓰레기통모형',60:'나카무라 스몰우드',
    62:'하향식 상향식',63:'매틀랜드 립스키',65:'형성평가 총괄평가',66:'내적타당성 외적타당성 신뢰도',67:'타당성 실험설계 진실험 준실험',
    71:'복잡성 공식화 집권화',74:'자원의존 조직군생태',76:'베버',77:'애드호크라시',78:'매트릭스',79:'민츠버그',
    88:'매슬로 허즈버그 ERG 알더퍼 앨더퍼',90:'브룸 기대이론 애덤스 공정성',92:'변혁적 리더십 거래적 리더십',94:'홉스테드',
    98:'균형성과표 BSC',104:'특정직 경력직 특수경력직',110:'전보 전직 승진 시보',112:'평정오류 강제배분',114:'징계 직위해제',116:'소청심사',
    122:'공직자윤리법 백지신탁 청탁금지법 재산등록 이해충돌',126:'국가재정법 국가재정운용계획',127:'일반회계 특별회계 기금',
    128:'추가경정예산 추경 수정예산',129:'준예산 가예산 잠정예산',130:'조세지출 통합재정',136:'영기준예산 ZBB',
    138:'총액배분 자율편성 성과관리',140:'주민참여예산',142:'국회 예산안',144:'예산의 이용 전용 이월 예비비',145:'감사원 세계잉여금 결산심사',
    148:'국민권익위원회',159:'지방의회 지방자치단체장',160:'위임사무 자치사무',162:'라이트 로즈',164:'행정협의회 특별지방자치단체',
    167:'지방세 세외수입',168:'지방교부세 조정교부금 국고보조금',169:'재정자립도 재정자주도',171:'주민소환 주민투표 주민감사청구 주민조례발안 주민소송'
  }
};
export const topicMatches=(t,q)=>{
  const key=cleanSearch(q).replace(/^(?:테마|포인트|point|t)(?=\d)/u,'');
  if(!key)return true;
  if(/^\d+$/u.test(key))return !!t.number&&Number(t.number)===Number(key);
  const alias=aliases[t.subject]?.[Number(t.number)];
  return [t.title,t.chapterTitle,t.partTitle,t.number,t.id,alias].some(v=>v&&cleanSearch(v).includes(key));
};
export const practiceStats=()=>({전체:0,미풀이:0,오답:0,'△':0,정답:0});
function count(stats,row){
  stats.전체++;
  stats[row.status]++;
}
export function filterPractice(index,catalog,f,shuffle=new Map()){
  const stats=practiceStats(),topics=new Map(catalog.map(t=>[t.id,practiceStats()]));
  topics.set('-',practiceStats());
  const selected=new Set(f.topics),term=cleanSearch(f.query),rows=[];
  for(const group of index.rows){
    const item=group.copies.find(r=>(!f.agency||r.agency===f.agency)&&(!f.grade||r.grade===f.grade)&&
      (!f.from||r.year>=f.from)&&(!f.to||r.year<=f.to)&&(!term||r.search.includes(term)));
    if(!item)continue;
    const ids=item.ids.length?(f.related?item.ids:item.ids.slice(0,1)):['-'];
    for(const id of ids)if(topics.has(id))count(topics.get(id),item);
    if(selected.size&&!ids.some(id=>selected.has(id)))continue;
    count(stats,item);
    if(f.status==='전체'||item.status===f.status)rows.push(item);
  }
  if(f.order==='무작위')rows.sort((a,b)=>(shuffle.get(a.key)??0)-(shuffle.get(b.key)??0));
  else if(f.order==='과거순')rows.sort((a,b)=>compare(a.year,b.year)||compare(a.day,b.day)||byYear(a,b));
  else rows.sort(byYear);
  return {rows,stats,topics};
}

export const practiceRef=r=>({doc:r.doc.id,number:r.number});
export function practiceDraft(subject,items){
  return {token:crypto.randomUUID(),subject,position:0,marks:{},refs:items.map(r=>({key:r.key,stable:r.stable,content:r.content,answers:r.answers.join(','),size:r.size}))};
}
export function restorePractice(draft,index,subject){
  if(!draft||draft.subject!==subject||!draft.token||!draft.refs?.length)return;
  const rows=draft.refs.map(r=>index.byKey.get(r.key)||index.byStable.get(r.stable));
  if(rows.some((r,i)=>!r||r.content!==draft.refs[i].content||r.stable!==draft.refs[i].stable||
    r.answers.join(',')!==draft.refs[i].answers||r.size!==draft.refs[i].size)||
    new Set(rows.map(r=>r.key)).size!==rows.length)return;
  return rows;
}
export function practiceGrade(items,marks,{scoreBlanks=false}={}){
  const rows=[],wrong=[],uncertain=[],details={},skipped=[],pending=[],positions=[];
  for(const [i,r] of items.entries()){
    const mark=marks[i],choice=mark?.choice===undefined?0:mark.choice;
    if(!Number.isInteger(choice)||choice<(scoreBlanks?0:1)||choice>r.size){skipped.push(i);continue}
    if(r.textOnly||!r.answers.length||r.conflict){pending.push(i);continue}
    const n=rows.push(r);
    positions.push(i);
    if(!r.answers.includes(choice))wrong.push(n);
    else if(mark.doubt)uncertain.push(n);
    else continue;
    details[n]={reason:'',choice};
  }
  return {rows,positions,wrong,uncertain,details,skipped,pending};
}
