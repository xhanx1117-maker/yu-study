import {mergeNextPreferences,validateNextPreferences} from './next-paper-preferences.js';

// Preferences for automatic practice only. A numbered position belongs to
// the original PDF, subject and form, never to the current review packet.
const clean=v=>typeof v==='string'?v.normalize('NFC').replace(/\s+/gu,' ').trim():'';
const flat=v=>clean(v).replace(/\s/g,'');
const languages=new Set(['국어','영어']);
export function sourceKey(d,n){
  if(!d?.subject||!d.hash||!Number.isInteger(n)||n<1||n>d.count||d.deleted||d.generatedItem||d.practicePaper)return '';
  return JSON.stringify([d.subject,d.hash,clean(d.form),n]);
}

const kinds=new Map([
  ['한자표기','한자 표기'],['한자독음','한자 독음'],['한자성어','한자성어'],['사자성어','한자성어'],
  ['고전시가','고전시가'],['고전시조','고전시가'],['향가','고전시가'],['고려가요','고전시가'],
  ['한자성어암기','한자성어'],['한문독해','한문 독해']
]);
// These are prompts for translation of a sentence, not a request to
// translate an inference, title or main point from an English passage.
const translation=/^(?:다음|아래|주어진)?(?:밑줄친)?(?:우리말|한국어|한글)?(?:문장|글|표현|부분)?(?:을|를|중)?(?:영어로|영문으로|영작)(?:가장)?(?:바르게|잘못|잘|옳게|자연스럽게|정확하게)?(?:옮긴|번역한|표현한|영작한|한|쓴|옮기지않은)(?:것(?:으로|중)(?:가장)?(?:옳은|옳지않은|적절한|적절하지않은|어색한))?것은$/u;
const classic=/고전시가|고려가요|사설시조|평시조|향가|연시조|경기체가|고시조/u;
const quote=/[「『〈<](?:관동별곡|사미인곡|속미인곡|청산별곡|서경별곡|면앙정가|누항사|상춘곡|성산별곡|어부사시사|도산십이곡|규원가|만흥|강호사시가|가시리|찬기파랑가|제망매가|정과정곡?|동동)[」』〉>]/u;
const literary=/감상|화자|시적|작품|시상|정서|표현상|시조|운율|다음시를|시가|시어|공통점|시의|주제/u;

export function automaticReason(subject,{parts,text,kind}={}){
  if(!languages.has(subject))return '';
  const raw=clean(text).slice(0,6000);
  const rawStem=raw.split(/[①②③④⑤]/u,1)[0].split(/[?？]/u,1)[0];
  const stem=(flat(parts?.[1])||flat(rawStem)).split(/[?？]/u,1)[0].replace(/^(?:문)?\d{1,3}[.．)]/u,'')
    .replace(/[.。]$/u,'').replace(/것을(?:모두)?고르시오$/u,'것은');
  const label=flat(kind).replace(/^(?:문학|어휘|문법|독해|한자)[:·>-]/u,'');
  if(subject==='영어'){
    if(/^(?:영작|한영번역|문장영작|우리말영작)$/.test(label)||translation.test(stem.replace(/^다음중/u,'')))return '한영 문장 번역';
    if(/^(?:다음)?(?:영어)?(?:단어|어휘)(?:중|의)(?:철자|강세|발음|악센트)(?:가|이|를|을)/.test(stem)||
      /^(?:다음)?(?:중)?(?:철자|강세)가(?:옳은|틀린|다른|맞는)/.test(stem))return '철자·강세 암기';
    return '';
  }
  if(kinds.has(label))return kinds.get(label);
  if(/(?:한자(?:어)?의?표기|한자(?:어)?(?:를|로)쓴것)(?:가|이|로|으로|중|를)?(?:가장)?(?:적절한|적절하지않은|잘못된|옳은|옳지않은|바른|바르지않은)것은$/u.test(stem))return '한자 표기';
  if(/(?:한자(?:어)?(?:로|의표기|표기|표기로|를바르게|를잘못|를옳게)|한자로(?:바르게|잘못|옳게)쓴|한자표기가|한자표기를)(?:가장|바르게|잘못|옳게|바르지않게|적절하게)*(?:적절하지않은|적절한|옳지않은|옳은|바른|틀린|바르지않은|맞는|쓴|적은|고른|표기한|나타낸|짝지은)것은[?？.]?$/.test(stem)||
    /(?:한자(?:어)?의?(?:표기|쓰임)|한자어를한자)로?(?:가|이|를|을)?(?:바른|바르지않은|옳은|옳지않은|잘못된)것은[?？.]?$/.test(stem))return '한자 표기';
  if(/한자(?:어)?의?(?:독음|읽는법|음과뜻|음|훈독)(?:으로|이|을|가|은|과)/.test(stem)||
     /한자(?:어)?를(?:바르게|잘못|옳게)읽은/.test(stem))return '한자 독음';
  if(/(?:사자|한자|고사)성어(?:로|를|와|의|에|가|는|중|이다|$)/.test(stem)&&
    !/추론|주장|서술방식|전개방식|중심내용/.test(stem))return '한자성어';
  if(/^(?:다음|밑줄친)?한문(?:을|의|구절을|문장을)(?:풀이|해석|우리말)/.test(stem))return '한문 독해';
  if(/^(?:다음|이)(?:시조|고전시가|가사작품|향가|고려가요|사설시조|연시조)(?:의|를|에|는|와)/.test(stem)&&
    !/관점|글의내용|글의논지|설명한글|자료를바탕|추론/.test(stem))return '고전시가';
  const body=flat([parts?.[0],parts?.[2],raw].filter(Boolean).join(' ')).split(/[①②③④⑤]/u,1)[0];
  const oldLetters=(body.match(/[\u318d\u119e\ue000-\uf8ff]/gu)||[]).length;
  if((literary.test(stem)||/^(?:다음)?(?:\([가나다]\)|[가나다]~|위시)/.test(stem))&&
    (classic.test(stem)||quote.test(body)||oldLetters>=2&&/시조|시어|화자|감상|다음시|시상|정서|작품|운율/.test(stem)))return '고전시가';
  return '';
}

export function ruleEntry(doc,number){
  const id=sourceKey(doc,number);
  return id?{id,keys:[id],subject:doc.subject,title:[doc.title||doc.filename||doc.subject,number+'번'].join(' · ')}:null;
}
export function checkRules(rows){
  validateNextPreferences(rows);
  for(const r of rows){
    const [subject,hash,form,n]=JSON.parse(r.id);
    if(!['skip','available'].includes(r.mode)||r.keys.length!==1||subject!==r.subject||typeof hash!=='string'||
       !hash||typeof form!=='string'||!Number.isSafeInteger(n)||n<1||JSON.stringify([subject,hash,form,n])!==r.id)
      throw Error('문항 추천 설정 형식 오류');
  }
}
export const mergeRules=mergeNextPreferences;
export function setRule(s,entry,mode,expected){
  const rows=s.questionPreferences??=[];
  const old=rows.find(r=>r.id===entry.id);
  if(old?.revision!==expected)throw Error('추천 설정이 바뀌었어요. 문항을 다시 열어 주세요.');
  const record={...entry,mode,revision:crypto.randomUUID(),parents:old?[...old.parents,old.revision]:[]};
  checkRules([record]);
  if(old)rows[rows.indexOf(old)]=record;
  else rows.push(record);
  return record;
}

// The short-lived index belongs to a single view of the archive. It stores
// no question text or history in the preference list.
export function recommendationFilter(s,index,profiles){
  const rules=new Map((s.questionPreferences||[]).map(r=>[r.id,r.mode]));
  let local,tags;
  const banks=new Map(),papers=new WeakMap();
  return function reason(d,n,row){
    if(!d||d.generatedItem||d.practicePaper)return '';
    const mode=rules.size&&rules.get(sourceKey(d,n));
    if(mode)return mode==='skip'?'직접 제외':'';
    if(!languages.has(d.subject))return '';
    local??=new Map((s.questions||[]).map(q=>[q.doc+'#'+q.number,q]));
    tags??=new Map((s.bankTags||[]).map(q=>[q.id,q]));
    if(!papers.has(d))papers.set(d,index?.paperFor?.(d)?.id||d.officialPaperId||d.id);
    const bank=papers.get(d);
    if(profiles&&!banks.has(bank))banks.set(bank,new Map((profiles.get(bank)||[]).map(q=>[q.number,q.scopeReason])));
    const q=local.get(d.id+'#'+n),t=tags.get(bank+'-Q'+n),scan=d.detected?.[n];
    return banks.get(bank)?.get(n)||automaticReason(d.subject,{
      parts:row?.parts||q?.parts,
      text:row?.text||scan?.text||q?.text,
      kind:q?.classificationNeedsReview||t?.classificationNeedsReview?'':q?.concept||t?.concept||scan?.concept
    });
  };
}
