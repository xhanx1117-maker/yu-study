import {themes} from './model.js';
import {resourceIndex} from './study-resources.js';

// A private classification package records the exact edition and catalog used during review.
// Its contents can only fill an empty slot. An existing bank revision also protects an explicit removal.
export function reviewedThemes(archive,pkg,apply=false){
  if(pkg?.format!=='yu-study-reviewed-themes'||pkg.version!==1||!Array.isArray(pkg.papers)||!pkg.papers.length)throw Error('검증 테마 패키지 형식을 확인하세요.');
  const catalog=new Map(themes({schemaVersion:1,books:archive.books,guide:true}).map(t=>[t.id,t]));
  const resources=resourceIndex(archive),tags=new Map((archive.bankTags||[]).map(t=>[t.id,t]));
  const questions=new Map(archive.questions.map(q=>[q.id,q]));
  const updates=[],localUpdates=[],seen=new Set();
  const result={total:0,bank:0,wrong:0,preserved:0,localProtected:0,unavailable:0};
  for(const source of pkg.papers){
    if(!source||!/^PRB-[A-F0-9]{16}$/.test(source.id)||![source.contentHash,source.pdfHash].every(h=>/^[a-f0-9]{64}$/.test(h))||
      !Array.isArray(source.items)||!source.items.length||source.items.length>300)throw Error('분류 패키지의 시험지별 문항을 확인하세요.');
    const paper=resources.byPaper.get(source.id);
    const exact=paper&&paper.contentHash===source.contentHash&&paper.pdfHash===source.pdfHash&&paper.form===source.form&&
      paper.subject===source.subject&&(!resources.trashedPapers.has(paper.id)||resources.members.has(paper.id));
    const originals=exact?(resources.members.get(paper.id)||[]).filter(d=>d.hash===paper.pdfHash&&!d.deleted):[];
    for(const item of source.items){
      const number=item?.number,id=source.id+'-Q'+number;
      if(!Number.isInteger(number)||number<1||number>300||seen.has(id)||!item?.theme?.id)throw Error('문항 번호·테마 ID 또는 중복을 확인하세요.');
      seen.add(id);result.total++;
      const secondary=item.secondaryThemes??[];
      if(!Array.isArray(secondary)||secondary.length>4)throw Error('보조 테마 목록을 확인하세요.');
      const wanted=[item.theme,...secondary],ids=wanted.map(w=>w?.id);
      if(new Set(ids).size!==ids.length)throw Error('같은 문항의 테마가 중복되었습니다.');
      if(!exact||number>paper.count||!wanted.every(w=>{
        const t=catalog.get(w?.id);
        return t?.enabled&&t.subject===paper.subject&&t.book===w.book&&String(t.number)===w.number&&t.title===w.title;
      })){result.unavailable++;continue}
      const [theme,...otherThemes]=ids;
      const locals=originals.flatMap(d=>{
        const q=questions.get(d.id+'#'+number);
        return q?.doc===d.id&&q.number===number?[q]:[];
      });
      const differs=q=>q.theme!==theme||JSON.stringify(q.secondary||[])!==JSON.stringify(otherThemes);
      // An explicit local choice or clear takes precedence over a proposed bank-wide tag.
      if(locals.some(q=>q.classificationNeedsReview||differs(q)&&
        (q.theme||q.secondary?.length||q.editVersions?.theme||q.editVersions?.secondary||q.themesBySubject))){
        result.localProtected++;continue;
      }
      const previous=tags.get(id);
      if(previous){
        result.preserved++;
        if(differs(previous))continue;
      }
      else{
        updates.push({id,number,paperId:paper.id,subject:paper.subject,group:'',theme,secondary:otherThemes,concept:'',difficulty:'',parents:[]});
        result.bank++;
      }
      for(const q of locals){
        if(q.theme||q.secondary?.length)continue;
        localUpdates.push([q,theme,otherThemes]);result.wrong++;
      }
    }
  }
  if(apply){
    if(updates.length)(archive.bankTags??=[]).push(...updates.map(t=>({...t,revision:crypto.randomUUID()})));
    for(const [question,theme,secondary] of localUpdates){question.theme=theme;question.secondary=[...secondary]}
  }
  return result;
}
