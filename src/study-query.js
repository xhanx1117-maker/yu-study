import {transaction} from './db.js';
import {initial} from './model.js';
import {chronological,validDay} from './study-events.js';
import {correctStudyRow,revisionKey} from './study-store.js';

export function queryStudy(from,to,subject='',cache){
  if(!validDay(from)||!validDay(to)||from>to)throw Error('학습 기간의 시작일과 종료일을 확인하세요.');
  return transaction(cache?['studyLog','meta']:['studyLog'],'readonly',({studyLog,meta},read,done)=>{
    function select(revision){
      const prior=cache?.range;
      if(prior&&prior.revision===revision&&prior.from<=from&&prior.to>=to&&(!prior.subject||prior.subject===subject)){
        done(prior.rows.filter(r=>r.day>=from&&r.day<=to&&(!subject||r.subject===subject)));return;
      }
      const index=studyLog.index(subject?'subjectDay':'day');
      const range=subject?IDBKeyRange.bound([subject,from],[subject,to]):IDBKeyRange.bound(from,to);
      read(index.getAll(range),rows=>{
        rows.sort(chronological);
        if(cache)cache.range=rows.length<=8192?{from,to,subject,revision,rows}:null;
        done(rows);
      });
    }
    if(cache)read(meta.get(revisionKey),select);else select();
  });
}
export function correctStudy(row,date){
  return transaction(['meta','studyLog'],'readwrite',({meta,studyLog},read)=>{
    read(meta.get('archive'),s=>correctStudyRow(studyLog,read,row,date,s||initial(),meta));
  });
}
