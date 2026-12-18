// Only page positions and approved edition digests. The actual books stay on the device.
import {b5ById,guideLookup,guideSubject} from './b5-types.js';

export const guideBooks={
  국어:{size:24,title:'실전 풀이법',hash:'0979c887fadd4f75a57cdf2c732a41c8bbe47bad0c176ba3fc4c16668602c8df'},
  영어:{size:24,title:'실전 풀이법',hash:'ea2648780719f22a25f70dca5c0b976c3593875052f39f30c213d02253bdf06f'},
  행정법:{size:74,title:'필기노트',hash:'3183a31004631081c5ee5cec7bb61115fbda8217d21a524ea7849d5032e81d54',
    starts:[3,3,4,4,5,6,7,7,8,8,9,9,10,11,12,13,14,14,15,16,17,17,18,19,19,20,20,21,22,23,24,25,26,26,27,28,28,30,30,31,31,32,33,34,35,35,36,37,38,39,39,40,42,45,46,47,48,49,49,50,50,51,52,52,54,55,56,57,59,59,60,62,63,64,65,68,70,70,71,72,74],ends:{"27":21,"34":27,"37":29,"52":41,"53":44,"64":53,"66":56,"68":58,"71":61,"75":67,"76":69,"80":74}},
  행정학:{size:68,title:'필기노트',hash:'2d02c6251953b0b8e2d9143ea4713890eba72758aff8309d13ae33dcbd3ffd16',
    starts:[5,5,5,5,6,6,7,7,7,7,8,8,8,9,9,10,10,10,10,11,11,11,12,12,12,12,12,13,13,13,13,13,14,14,14,14,14,15,15,15,15,16,16,16,16,17,17,17,17,17,18,18,18,18,18,19,19,19,19,20,20,20,20,21,21,21,22,22,22,23,23,23,24,24,24,24,25,25,25,25,26,26,26,27,27,27,28,28,28,29,29,30,30,31,31,31,31,31,32,32,32,32,33,33,34,34,34,34,35,35,36,36,36,37,37,38,38,39,39,39,39,40,41,42,42,43,43,43,44,44,44,45,45,45,45,46,46,46,47,47,47,48,48,49,49,50,50,50,51,51,51,51,51,52,52,52,53,53,54,55,55,56,56,57,57,58,58,59,60,60,61]}
};
export const combinedHash='ea39e1c90bf400522b23f5b7288c331cfbae6895e824ef0c71dce4f07e17c3ed';
export const guideSubjects=Object.keys(guideBooks);
export function editionSubjects(hash){
  return hash===combinedHash?['국어','영어']:guideSubjects.filter(s=>guideBooks[s].hash===hash);
}
export function guidePage(theme){
  if(!theme||theme.enabled===false||!Object.hasOwn(guideBooks,theme.subject))return;
  const {id,subject}=theme,book=guideBooks[subject];
  if(guideSubject(subject)){
    const t=b5ById.get(id);
    if(t?.subject===subject&&t.guide&&t.code===theme.code)return {...t,start:t.page,end:t.page};
    return;
  }
  const law=subject==='행정법',n=Number(theme.number);
  if(!Number.isInteger(n)||n<1||!book.starts[n-1]||
    id!==(law?'AL-':'PA-')+String(n).padStart(law?2:3,'0'))return;
  const start=book.starts[n-1];
  return {...theme,start,end:book.ends?.[n]||start};
}
export const pageLabel=t=>(t.start===t.end?t.start:t.start+'~'+t.end)+'쪽';
export const topicName=t=>[t.number,t.title].filter(Boolean).join(' ');

// Match the verified paper and the user's own primary tag before considering a bank tag.
// Never infer a subject or attach another book just because its theme number matches.
export function topicResolver(s,resources,catalog,{
  local=new Map((s.questions||[]).map(q=>[q.id,q])),
  tags=new Map((s.bankTags||[]).map(t=>[t.id,t]))
}={}){
  const topics=new Map(catalog.map(t=>[t.id,t])),b5=guideLookup(s,resources,{local,tags});
  return (doc,n,row,paperId)=>{
    if(!doc||doc.deleted)return [];
    if(guideSubject(doc.subject))return b5(doc,n,row);
    const q=local.get(doc.id+'#'+n)||row;
    if(q?.classificationNeedsReview)return [];
    const paper=paperId||resources?.paperFor?.(doc)?.id||doc.officialPaperId;
    const tag=paper&&tags.get(paper+'-Q'+n);
    const chosen=q?.theme||q?.secondary?.length||q?.editVersions?.theme||q?.guideOverride?q:tag;
    if(!chosen?.theme||chosen.subject&&chosen.subject!==doc.subject)return [];
    return [...new Set([chosen.theme,...(chosen.secondary||[])])].map(id=>topics.get(id))
      .filter(t=>t?.subject===doc.subject&&t.enabled!==false);
  };
}
export function reviewTopics(items){
  const seen=new Map();
  for(const list of items)for(const t of list||[]){
    const page=guidePage(t);if(page)seen.set(page.id,page);
  }
  return [...seen.values()].sort((a,b)=>guideSubjects.indexOf(a.subject)-guideSubjects.indexOf(b.subject)||a.start-b.start||
    String(a.number).localeCompare(String(b.number),'ko',{numeric:true}));
}
