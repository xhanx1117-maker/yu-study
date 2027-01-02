import {baseAttempt} from './analysis-policy.js';
import {usableTime,median} from './pace-model.js';

// Reflection IDs refer to immutable source, choice and grade revisions.
// Only a matching current grade can affect the scheduling projection.
export function applyRecallDoubts(events,s,docs,subject){
  const marks=(s.answerReflections||[]).filter(r=>r.reason==='guess'||r.reason==='pair');
  if(!marks.length)return events;
  const papers=new Map(),sheets=new Map(),keys=new Set();
  for(const a of s.sessions||[])if(a.kind!=='worksheet'&&a.grading?.confirmed)papers.set(a.id,a);
  for(const sheet of s.worksheets||[])for(const a of sheet.attempts||[])
    if(a.confirmed&&a.board)sheets.set(a.id,{sheet,a});
  const sources=new Map();
  for(const d of docs.values())if(d.subject===subject&&d.hash){
    sources.set(d.hash,sources.has(d.hash)?null:d);
  }
  const key=(id,doc,n)=>JSON.stringify([id,doc,n]);
  for(const mark of marks){
    let parts;
    try{parts=JSON.parse(mark.id)}catch{continue}
    if(!Array.isArray(parts)||parts.length!==8)continue;
    const [id,rev,paper,hash,name,serial,n,pick]=parts,d=sources.get(hash);
    if(name!==subject||!d||d.deleted||!(n>=1&&n<=d.count)||!Number.isInteger(pick)||pick<1||pick>5)continue;
    const original=papers.get(id),saved=sheets.get(id);
    if(original&&saved)continue;
    if(original){
      const g=original.grading;
      if(original.doc!==d.id||serial!==n||hash!==paper||rev!==g.revision||g.total!==d.count||
         g.details?.[n]?.choice!==pick||g.answerExposure?.[n])continue;
    }else if(saved){
      const {sheet,a}=saved,ref=sheet.refs?.[serial-1];
      if(!ref||ref.doc!==d.id||ref.number!==n||rev!==a.revision||sheet.inkPaper?.hash!==paper||
         a.gradedSubject&&a.gradedSubject!==subject||a.answerExposure?.[serial]||
         a.boardPicks?.[serial]?.choice!==pick||a.boardPicks[serial].omitted||
         sheet.refs.filter(v=>v.doc===d.id&&v.number===n).length!==1)continue;
    }else continue;
    keys.add(key(id,d.id,n));
  }
  if(!keys.size)return events;
  return events.map(e=>e.subject===subject&&e.kind==='grade'&&e.correct&&!e.uncertain&&e.session&&
    keys.has(key(baseAttempt(e.session),e.doc,e.number))?{...e,uncertain:true}:e);
}

// Surface only repeated long correct answers on distinct fresh originals.
// A long shared passage or a single lengthy question isn't a speed diagnosis.
export function repeatedTiming(schedule,pace,from,subject){
  if(!['국어','영어'].includes(subject)||!pace?.compare||!from)return;
  const groups=new Map();
  for(const r of schedule.history||[]){
    const e=r.latest,unit=e?.groups?.[0];
    if(e?.kind!=='grade'||!e.session||e.subject!==subject||!e.fresh||!e.correct||e.uncertain||
       !(e.day>=from&&e.day<=schedule.today)||!(e.weight>=.75)||!unit?.theme||!unit.themeTitle||
       e.sample?.quality!=='focus'||e.sample.doubt||!usableTime(e.sample))continue;
    const doc=schedule.docs.get(e.doc);
    if(!doc||!schedule.available(doc)||schedule.passageOf(doc,e.number))continue;
    const measure=pace.compare(e);
    if(!measure?.slow)continue;
    if(!groups.has(unit.theme))groups.set(unit.theme,{id:unit.theme,title:unit.themeTitle,days:new Set(),times:[],seen:new Set()});
    const g=groups.get(unit.theme);
    const body=schedule.bodyOf(doc,e.number)||r.key;
    if(!body||g.seen.has(body))continue;
    g.seen.add(body);g.days.add(e.day);g.times.push(measure.elapsed);
  }
  const first=[...groups.values()].filter(g=>g.days.size>=2)
    .sort((a,b)=>b.days.size-a.days.size||b.times.length-a.times.length)[0];
  if(first)return {id:first.id,title:first.title,count:first.times.length,seconds:median(first.times)};
}
