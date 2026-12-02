import {occurrenceId,periodRange,studyDay,validDay} from './study-events.js';

export const wrongPeriods=['전체 기간','오늘','어제','최근 7일','최근 30일','최근 3개월','직접 기간 지정'];

export function wrongDateRange(preset,start,end,now=new Date()){
  if(preset==='전체 기간')return null;
  if(preset==='직접 기간 지정'){
    if(!validDay(start)||!validDay(end)||start>end)throw Error('시작일과 종료일을 확인하세요.');
    return [start,end];
  }
  if(preset!=='최근 3개월')return periodRange(preset,now);
  const today=studyDay(now),boundary=new Date(today+'T12:00:00Z');
  const day=boundary.getUTCDate();
  // Clamp the date three calendar months back to that month's last day.
  boundary.setUTCMonth(boundary.getUTCMonth()-2,0);
  boundary.setUTCDate(Math.min(day,boundary.getUTCDate())+1);
  return [boundary.toISOString().slice(0,10),today];
}

export function workbookRowKey(row,resources,tags,preserveSources){
  if(row.printOccurrence)return 'occurrence:'+row.printOccurrence;
  if(!preserveSources){
    const p=resources?.paperFor(row.doc);
    if(p){
      const official=p.id+'-Q'+row.question.number;
      return row.doc.subject+'|'+(tags.get(official)?.group||official);
    }
  }
  return row.id;
}

export function wrongEventTime(value){
  const instant=value?.length===10?value+'T00:00:00+09:00':value;
  return Date.parse(instant)||0;
}

function eventDay(event){
  // A legacy local timestamp without an offset cannot be assigned a Korean day.
  const value=event.date||'';
  return validDay(value)?value:/(?:Z|[+-]\d\d:?\d\d)$/i.test(value)?studyDay(value):'';
}

export function datedNotebookRows(rows,range,repeat){
  if(!range&&!repeat)return rows;
  const picked=[];
  for(const row of rows){
    const matching=[];
    for(const e of row.events){
      const day=eventDay(e);
      if(range&&(!day||day<range[0]||day>range[1]))continue;
      if(repeat)picked.push({...row,printOccurrence:occurrenceId(e),wrongDay:day,wrongSession:e.session,latest:e.date||''});
      else matching.push(e);
    }
    if(matching.length){
      const last=matching.reduce((a,b)=>wrongEventTime(b.date)>wrongEventTime(a.date)?b:a);
      picked.push({...row,matchedEvents:matching,latest:last.date});
    }
  }
  return picked;
}
