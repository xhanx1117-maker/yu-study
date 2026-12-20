import {b5ById,guideSubject,validateB5} from './b5-types.js';
import {reviewGenerated} from './generated-model.js';

const label='약점 훈련';
const text=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(s);
const clean=s=>s.trim().replace(/\r\n?/gu,'\n');
const stem=s=>clean(s).normalize('NFKC').replace(/\s+/gu,' ').toLowerCase();
const list=(arr,max)=>Array.isArray(arr)&&arr.length===4&&arr.every(t=>text(t,max));
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),
  n=>n.toString(16).padStart(2,'0')).join('');

export function checkDrill(note,source=false){
  const subject=note.subjects?.[0];
  if(note.kind!=='mockQuestion'||!/^drill-[a-f0-9]{64}$/u.test(note.id)||!text(note.revision,100)||
     !guideSubject(subject)||!Array.isArray(note.subjects)||note.subjects.length!==1||
     !source&&(!text(note.drill?.title,60)||!/^pack-[a-f0-9]{64}$/u.test(note.drill.id)||!Number.isInteger(note.drill.number)||
     note.drill.number<1||note.drill.number>80||note.drill.size!==undefined&&(!Number.isInteger(note.drill.size)||
     note.drill.size<note.drill.number||note.drill.size>80))||!text(note.body,5000)||!list(note.choices,700)||
     !/^[1-4]$/u.test(note.answer)||!text(note.solution,3000)||!list(note.optionReasons,1500)||reviewGenerated(note))
    throw Error('약점 훈련 문항과 네 선지, 정답 및 선지별 풀이를 확인하세요.');
  validateB5({subject,b5Version:1,questions:[note]});
}

// The stable key is independent of answer, wording of explanations, file name
// and the order of choices. Reimporting cannot reset exposure or replace a key.
export async function readDrillPack(raw,now=new Date().toISOString()){
  if(typeof raw!=='string'||raw.length>1500000)throw Error('훈련 파일 크기를 확인하세요.');
  let pack;
  try{pack=JSON.parse(raw.replace(/^\uFEFF/u,''))}catch{throw Error('훈련용 JSON 파일을 읽을 수 없어요.')}
  if(pack?.format!=='yu-study-drill'||pack.version!==1||!text(pack.title,60)||!guideSubject(pack.subject)||
    !Array.isArray(pack.questions)||!pack.questions.length||pack.questions.length>80)
    throw Error('국어 또는 영어 약점 훈련 전용 파일(1~80문항)을 선택하세요.');
  const {subject}=pack,title=clean(pack.title),seen=new Set(),rows=[];
  validateB5({subject,b5Version:1,questions:pack.questions});
  const batch='pack-'+await digest(JSON.stringify(pack));
  for(const [i,q] of pack.questions.entries()){
    const number=i+1;
    try{
      const key=text(q.body,5000)?stem(q.body):'';
      if(!key||!list(q.choices,700)||!list(q.optionReasons,1500)||!text(q.solution,3000)||
        !['number','string'].includes(typeof q.answer))throw Error('문제와 네 선지, 정답 및 해설이 모두 필요해요.');
      if(seen.has(key))throw Error('한 파일에 같은 문제가 두 번 있어요.');
      seen.add(key);
      const note={kind:'mockQuestion',id:'drill-'+await digest(subject+'|'+key),title:title+' · '+number+'번',
        drill:{title,id:batch,number,size:pack.questions.length},variant:label,subjects:[subject],b5:[...q.b5],body:clean(q.body),
        choices:q.choices.map(clean),answer:String(q.answer),solution:clean(q.solution),optionReasons:q.optionReasons.map(clean),
        questionIds:[],sources:[],asOf:'',created:now,updated:now,parents:[]};
      note.revision=await digest(JSON.stringify([note.id,note.choices,note.answer,note.solution,note.optionReasons,note.b5,batch]));
      checkDrill(note);rows.push(note);
    }catch(e){throw Error(subject+' '+number+'번 · '+e.message)}
  }
  return rows;
}

export function mergeDrills(s,notes){
  const added=[],known=new Map((s.studyNotes||[]).map(n=>[n.id,n]));
  for(const note of notes){
    const old=known.get(note.id);
    if(old){
      if(!old.drill||JSON.stringify([old.b5,old.choices,old.answer])!==JSON.stringify([note.b5,note.choices,note.answer]))
        throw Error(note.title+' · 저장한 문제와 유형, 선택지 또는 정답이 달라요. 파일을 확인하세요.');
      continue;
    }
    known.set(note.id,note);added.push(note);
  }
  if(added.length)(s.studyNotes??=[]).push(...added);
  return added.length;
}

export function drillBatches(s,subject){
  const batches=new Map();
  for(const n of s.studyNotes||[]){
    if(!n.drill||subject&&n.subjects[0]!==subject)continue;
    const {id,title}=n.drill;
    if(!batches.has(id))batches.set(id,{id,title,subject:n.subjects[0],count:0,active:0});
    const row=batches.get(id);row.count++;if(!n.hiddenAt)row.active++;
  }
  return [...batches.values()];
}
export function toggleDrill(s,id,enabled,now=new Date().toISOString()){
  for(const n of s.studyNotes||[])if(n.drill?.id===id&&Boolean(n.hiddenAt)===enabled){
    n.parents=[...new Set([...(n.parents||[]),n.revision])];n.revision=crypto.randomUUID();n.updated=now;
    if(enabled)delete n.hiddenAt;else n.hiddenAt=now;
  }
}

export function drillTopics(topics,notes,subject){
  const list=topics.map(t=>({...t})),index=new Map(list.map(t=>[t.theme,t]));
  for(const n of notes||[]){
    if(!n.drill||n.hiddenAt||subject&&n.subjects[0]!==subject)continue;
    const t=b5ById.get('b5-'+n.b5[0]);
    if(!t)continue;
    if(!index.has(t.id)){
      const topic={subject:t.subject,theme:t.id,title:t.number+' '+t.title+' · 풀이법 '+t.page+'쪽',wrong:0,flags:0,priority:0};
      list.push(topic);index.set(t.id,topic);
    }
    const entry=index.get(t.id);entry.supply=(entry.supply||0)+1;
  }
  return list;
}

// The request contains only public guide labels and desired counts, never an
// original passage, mark, learner ID, local path or performance statistic.
export function drillRequest(subject,topics,count){
  const selection=topics.map(t=>({row:b5ById.get(t.theme),weight:Math.max(.1,t.priority||0),count:0}));
  if(!selection.length||selection.some(t=>t.row?.subject!==subject)||!Number.isInteger(count)||count<1||count>25)
    throw Error('훈련할 풀이법 유형과 1~25 사이의 문항 수를 선택하세요.');
  for(let i=0;i<count;i++)selection.reduce((a,b)=>a.weight/(a.count+1)>=b.weight/(b.count+1)?a:b).count++;
  const plan=selection.filter(t=>t.count).map(({row,count})=>({code:row.code,type:row.number+' '+row.title,count}));
  return ['9급 '+subject+' 약점 훈련용 미공개 창작 '+count+'문항을 아래 유형별로 제작해 주세요.',
    '각 문항은 독립적인 새 지문·조건으로 구성하세요. 주어진 정보로 정답 하나가 성립하는지 검증하고 네 선지의 판단 근거를 순서대로 한국어로 작성하세요.',
    '본문에 발문과 필요한 지문을 모두 넣으세요. 번호, 정답과 해설은 본문에 넣지 마세요. 선택지에도 번호는 붙이지 마세요.',
    'b5 배열 첫 코드는 아래 주 유형입니다. 선지당 최대 700자, 본문은 5,000자, 해설은 3,000자, 선지별 근거는 1,500자까지입니다.',
    JSON.stringify(plan),'아래 형식의 JSON 파일 하나로 반환해 주세요.',
    JSON.stringify({format:'yu-study-drill',version:1,title:subject+' 집중 연습',subject,questions:[{
      b5:[plan[0].code],body:'발문과 지문',choices:['첫째','둘째','셋째','넷째'],answer:1,solution:'정답 근거와 빠른 풀이',
      optionReasons:['첫째 근거','둘째 근거','셋째 근거','넷째 근거']}]})].join('\n\n');
}
