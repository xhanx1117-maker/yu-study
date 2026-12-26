import {gradeOf,identity,publishedExtraSitting,subjectName} from './exam-identity.js';
import {libraryExamCategory} from './library-labels.js';
import {guidePage,pageLabel} from './guide-catalog.js';

// Only the list uses a short source line. File names, raw stems, alternate
// tags and booklet identity remain available to search, detail and printing.
const tidy=s=>String(s||'').normalize('NFKC').replace(/\.pdf$/i,'').replace(/[_\s]+/gu,' ')
  .replace(/(?:순수|혼합)?문제지?|책형(?:미상|불명)?|정규|(?:^|\s)[가나다라마바사아자차카타파하A-Z]형(?=\s|$)/gu,' ')
  .replace(/\s+/gu,' ').trim();
export function noteSource(doc,number,paper){
  const subject=subjectName(doc.subject)||'';
  const slot=[subject,number+'번'].filter(Boolean).join(' ');
  if(doc.practicePaper)return {exam:['모의고사',doc.practicePaper.round&&doc.practicePaper.round+'회'].filter(Boolean).join(' '),slot};
  if(doc.generatedItem)return {exam:doc.generatedItem.drill?'약점 훈련':'창작 문항',slot};
  const meta=identity(doc),extra=publishedExtraSitting(doc)||(paper&&publishedExtraSitting(paper));
  const category=libraryExamCategory(doc,paper);
  const family=extra||(!['기타 시험','기타','미분류',''].includes(meta.exam)&&tidy(meta.exam))||
    (category!=='기타 시험'&&category)||'';
  const base=family.length>12&&category!=='기타 시험'?category:family;
  const grade=doc.reviewReasons?.includes('급수 불일치')?'':meta.grade||
    (!doc.classificationLocked&&gradeOf(paper?.grade||paper?.exam||doc.title));
  const year=/^(19|20)\d{2}$/.test(meta.year)?meta.year:'';
  const schedule= extra?'하반기':meta.schedule==='정규'?'':tidy(meta.schedule);
  const round=meta.round&&/^\d+$/.test(meta.round)?meta.round+'회':'';
  const when=(schedule&&!base.includes(schedule)?schedule:'')||round;
  return {exam:[year,base,grade,when].filter(Boolean).join(' '),slot};
}
export function noteLabel(row,review,paper){
  const {doc,question:q,linked,count,matchedEvents}=row;
  const {exam,slot}=noteSource(doc,q.number,paper),theme=linked[0];
  const page=guidePage(theme);
  const reference=theme?.guide&&theme.page?'풀이법 '+theme.page+'쪽':page?pageLabel(page):'';
  const finished=q.status==='숙지 완료';
  const repeat=count>1&&!finished;
  const due=review?.late===0&&!finished;
  const status=matchedEvents?'기간 내 '+matchedEvents.length+'회 · 누적 '+count+'회':
    finished?'숙지 완료':repeat?'오답 '+count+'회':
    q.status&&q.status!=='미복습'?q.status:'';
  const number=String(theme?.number??'');
  const title=theme?.title||'';
  const source=[exam,slot].filter(Boolean).join(' · ');
  return {title:title||source,number:title?number:'',source:title?source:'',reference,
    more:Math.max(0,linked.length-1),status,repeat,due,finished};
}
