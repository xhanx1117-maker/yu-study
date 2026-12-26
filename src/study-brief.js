import {examList} from './exam-list.js';
import {recommendationData} from './recommendation-focus.js';
import {nextPapers} from './next-paper.js';
import {bookletGroups} from './booklet-views.js';
import {coachPaperRef} from './study-coach.js';
import {subjects} from './model.js';

export function personalStudy(s,index,inventory,files,subject,range,now=new Date()){
  const analyze=recommendationData(s,index),papers=[...s.documents,...index.virtual];
  const booklets=bookletGroups(papers.map(d=>({d})),s,index);
  const targets=examList(s.targetExam).filter(t=>t?.name).map(t=>({name:t.name,day:t.day}));
  const priorities=[],nextCandidates=[];
  for(const sub of subject?[subject]:subjects){
    const plan=analyze(sub,now,range);
    priorities.push({subject:sub,recovered:plan.recovered,markedMastered:plan.mastered,
      review:plan.ranked.slice(0,4).map(t=>({topic:t.label,questionIds:t.items.map(q=>q.id),
        repeated:t.repeated,graded:t.group.tested,correct:t.group.correct,recordedReasons:Object.fromEntries(t.reasons)}))});
    const choices=nextPapers(s,{subject:sub},papers,files,index,{now,plan,booklets});
    let included=0;
    for(const choice of choices){
      const ref=coachPaperRef(choice.d,index.paperFor(choice.d));
      if(!inventory.has(ref))continue;
      nextCandidates.push({ref,subject:sub,title:choice.d.title,goal:choice.goal,relatedQuestions:choice.links.map(l=>({number:l.number,topic:l.label,kind:l.kind}))});
      if(++included===3)break;
    }
  }
  return {targets,priorities,nextCandidates};
}
