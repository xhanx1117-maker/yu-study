import {themes} from './model.js';
import {previousRange,topicFor} from './diagnosis-model.js';

export const themeSubjects=['행정법','행정학'];

// Chapter boundaries belong to the book. For flat books only, partition the
// printed theme numbers (1–10, 11–20, ...), never the filtered result indices.
function bookUnits(catalog){
  const units=new Map(),byTheme=new Map();
  for(const t of catalog){
    const n=Number(String(t.number??'').normalize('NFKC').match(/\d+/)?.[0]);
    const start=Number.isSafeInteger(n)&&n>0?Math.floor((n-1)/10)*10+1:null;
    const id=JSON.stringify([t.book,t.chapterId||null,t.chapterId?null:start??t.id]);
    if(!units.has(id))units.set(id,{id,theme:t,title:t.chapterTitle||
      (start?'테마 '+start+'~'+(start+9):t.title),themes:[]});
    const unit=units.get(id);
    unit.themes.push(t);byTheme.set(t.id,unit);
  }
  return byTheme;
}
function tally(){
  return {tested:0,missed:0,entries:0,prior:{tested:0,missed:0,distinct:0},
    unique:new Set(),previous:new Set(),wrongs:new Map(),notebook:new Map()};
}
function count(row,ref,kind,day,prior){
  if(prior){
    row.prior.tested++;
    if(kind==='miss')row.prior.missed++;
    row.previous.add(ref.key);
    return;
  }
  if(kind==='wrong')row.entries++;
  else{
    row.tested++;
    row.unique.add(ref.key);
    if(kind!=='miss')return;
    row.missed++;
  }
  const sources=kind==='wrong'?row.notebook:row.wrongs;
  const old=sources.get(ref.key);
  if(old){
    old.count++;
    if(day>old.day){old.day=day;old.ref=ref}
  }else sources.set(ref.key,{ref,count:1,day});
}
function finish(row){
  row.distinct=row.unique.size;
  row.prior.distinct=row.previous.size;
  delete row.unique;
  delete row.previous;
  return row;
}

export function themeHistory(s,docs,resources){
  const catalog=themes({schemaVersion:1,books:s.books}).filter(t=>t.enabled&&themeSubjects.includes(t.subject));
  const themeMap=new Map(catalog.map(t=>[t.id,t])),units=bookUnits(catalog);
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t])),qs=new Map(s.questions.map(q=>[q.id,q]));
  const papers=new Map(),refs=new Map(),observations=new Map(themeSubjects.map(name=>[name,new Map()]));
  // Called only after the main history filter has excluded trash, PSAT and invalid dates.
  function add(id,number,day,subject,kind,correct){
    const days=observations.get(subject);
    if(!days)return;
    const uid=id+'#'+number;
    let ref=refs.get(uid);
    if(!ref){
      const doc=docs.get(id);
      if(!papers.has(id))papers.set(id,resources?.paperFor(doc)?.id||doc.officialPaperId||'');
      const question=qs.get(uid);
      const {key,theme}=topicFor(subject,uid,papers.get(id),number,question,tags,themeMap);
      ref={id:uid,doc,number,question,key,theme:themeMap.get(theme)};
      refs.set(uid,ref);
    }
    if(!days.has(day))days.set(day,[]);
    days.get(day).push({ref,kind:kind==='wrong'?'wrong':correct?'hit':'miss'});
  }

  function select(subject,[from,to],level='theme'){
    const prior=previousRange(from,to),total=tally(),unclassified=tally(),groups=new Map();
    for(const [day,items] of observations.get(subject)||[]){
      if(day>to||day<(prior?.[0]??from))continue;
      const before=day<from;
      for(const {ref,kind} of items){
        if(before&&kind==='wrong')continue;
        const theme=ref.theme;
        let row=unclassified;
        if(theme){
          const unit=level==='unit'?units.get(theme.id):null,id=unit?.id??theme.id;
          if(!groups.has(id))groups.set(id,{...tally(),id,unit,theme:unit?.theme??theme});
          row=groups.get(id);
        }
        count(row,ref,kind,day,before);
        count(total,ref,kind,day,before);
      }
    }
    const rows=[...groups.values()].filter(r=>r.tested||r.entries).map(finish);
    const known=total.tested-unclassified.tested;
    // With only the missed questions tagged, every apparent rate would be 100%.
    const onlyMisses=(all,unknown)=>all.tested>unknown.tested&&all.tested>all.missed&&
      all.tested-unknown.tested===all.missed-unknown.missed;
    return {subject,rows,total:finish(total),unclassified:finish(unclassified),prior,known,
      onlyMisses:onlyMisses(total,unclassified),priorOnlyMisses:onlyMisses(total.prior,unclassified.prior)};
  }
  return {add,select};
}

export function rankedThemes(group,sort){
  const entries=sort==='entries';
  const items=group.rows.filter(row=>entries?row.entries:row.tested);
  const rate=sort==='rate'&&!group.onlyMisses;
  return items.sort((a,b)=>{
    if(entries)return b.entries-a.entries||b.notebook.size-a.notebook.size||a.theme.path.localeCompare(b.theme.path,'ko');
    if(rate){
      if(Boolean(a.missed)!==Boolean(b.missed))return a.missed?-1:1;
      // Repeating the same question cannot make a small sample rank as strong evidence.
      const weakA=a.distinct<3,weakB=b.distinct<3;
      if(weakA!==weakB)return weakA?1:-1;
      if(!weakA){
        const difference=b.missed*a.tested-a.missed*b.tested;
        if(difference)return difference;
      }
    }
    return b.missed-a.missed||b.distinct-a.distinct||a.theme.title.localeCompare(b.theme.title,'ko');
  });
}
