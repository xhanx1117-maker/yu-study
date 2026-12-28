import {regionKey as regionId,sessionPassageLabels,reviewPassages} from './session-passages.js';
import {checkSessionOrder,sessionPosition} from './session-format.js';
import {materialKind} from './materials.js';
import {bookletLabel} from './exam-identity.js';
import {get} from './db.js';
import {openPdf,detect,textContent,pageText} from './pdf.js';
import {joinPassageRanges,passageMarker} from './passage-range.js';
import {cropProblem,needsRepair,regionRecord,usableRegion} from './region-records.js';
import {sortRows} from './notebook-model.js';
import {sheetSize,MM,planWorkbook,planPrintedExam,printSettings} from './workbook-layout.js';
import {inspectPrintRow,printWarnings} from './print-review.js';
import {regionVersion} from './exam-regions.js';
import {loadPrintFont,printFont} from './print-font.js';
import {workbookRowKey} from './workbook-selection.js';
import {examSource,adminSubject,adminSettings,adminInstructions,withInstructions,missingInstruction,clearPromptCache} from './admin-form.js';
import {paperCode} from './paper-code.js';
import {officialPromptAreas} from './official-shared-prompts.js';
import {printedColumn} from './print-columns.js';

// Cache only compact coordinates/text keyed by the immutable source, never PDF pages or bitmaps.
const repairedSources=new Map();
export function printCacheBytes(){
  let bytes=0;for(const map of repairedSources.values())bytes+=new Blob([JSON.stringify(map)]).size;
  return bytes;
}
export function clearPrintCache(){repairedSources.clear();clearPromptCache()}

export async function renderArea(page, region, scale, signal, maxPixels=7500000, pdf=null){
  signal.throwIfAborted();
  const original=page.getViewport({scale:1}), w=original.width*region.w,h=original.height*region.h;
  scale=Math.min(scale,4096/Math.max(w,h),Math.sqrt(maxPixels/(w*h)));
  const view=page.getViewport({scale}),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.ceil(w*scale));canvas.height=Math.max(1,Math.ceil(h*scale));
  if(page.pageNumber===5&&pdf?.fingerprints?.[0]==='3d5fbfa080d42d9bc21abd26a7f315f9'){
    const {renderOutline}=await import('./vector-client.js');
    if(await renderOutline(pdf,page.pageNumber,canvas,view,region,signal))return canvas;
  }
  const task=page.render({canvasContext:canvas.getContext('2d'),viewport:view,
    transform:[1,0,0,1,-region.x*view.width,-region.y*view.height],background:'white'});
  const abort=()=>task.cancel();signal.addEventListener('abort',abort,{once:true});
  try{await task.promise;return canvas}catch(error){canvas.width=canvas.height=1;signal.throwIfAborted();throw error}
  finally{signal.removeEventListener('abort',abort)}
}
const fullPage={x:0,y:0,w:1,h:1};
function checkedRegion(r){
  if(!usableRegion(r))
    throw Error('문항 영역을 원본 시험지에서 확인하세요.');
  return {...r,w:Math.min(r.w,1-r.x),h:Math.min(r.h,1-r.y)};
}
function measureArea(part,page,pixels){
  const view=page.getViewport({scale:1}),r=printedColumn(part,view);
  let x=r.x*view.width,y=r.y*view.height,w=r.w*view.width,h=r.h*view.height;
  const breaks=[];
  if(pixels){
    const {data,width,height}=pixels;
    const left=Math.max(0,Math.floor(r.x*width)),right=Math.min(width,Math.ceil((r.x+r.w)*width));
    const top=Math.max(0,Math.floor(r.y*height)),bottom=Math.min(height,Math.ceil((r.y+r.h)*height));
    let minX=right,minY=bottom,maxX=left-1,maxY=top-1,blankStart=top;
    let crossing=0;
    for(let cy=top;cy<bottom;cy++){
      let ink=false;
      for(let cx=left;cx<right;cx++){
        const i=(cy*width+cx)*4;
        if(cy===bottom-1&&bottom<height&&data[i]<150&&data[i+width*4]<150)crossing++;
        if(Math.min(data[i],data[i+1],data[i+2])<244){ink=true;minX=Math.min(minX,cx);maxX=Math.max(maxX,cx)}
      }
      if(ink){
        minY=Math.min(minY,cy);maxY=cy;
        if(cy-blankStart>=3)breaks.push((cy+blankStart)*.5/height*view.height);
        blankStart=cy+1;
      }
    }
    if(maxX<minX)part.edgeIssue='빈 영역';
    else if(crossing>=4&&crossing<(right-left)*.7)part.edgeIssue='아래쪽 잘림 가능성';
    // Trim just vacant outer margins of machine-detected regions; retain a safety
    // border. A manually specified rectangle always retains its exact dimensions.
    if(part.trim&&!part.measured&&maxX>=minX&&maxY>=minY){
      const nx=Math.max(x,(minX-4)/width*view.width),ny=Math.max(y,(minY-4)/height*view.height);
      w=Math.min(x+w,(maxX+5)/width*view.width)-nx;h=Math.min(y+h,(maxY+5)/height*view.height)-ny;
      x=nx;y=ny;
    }
  }
  return Object.assign(part,{x,y,width:w,height:h,pageWidth:view.width,pageHeight:view.height,
    oneColumn:!part.wholePage && r.w>.72,breaks:breaks.map(v=>v-y).filter(v=>v>0&&v<h)});
}

function labelsFor(row,options,seq,indexTheme) {
  const {doc,question:q,linked,count}=row,labels=[];
  const exam=[doc.year,doc.exam].filter(Boolean).join(' ');
  const grade=doc.title?.match(/[79]급/)?.[0];
  const examLabel=[exam,grade && !exam.includes('급')?grade:''].filter(Boolean).join(' ')||doc.title;
  const source=options.source?[examLabel,bookletLabel(doc.form)].filter(Boolean).join(' · '):'';
  const line=[options.serial?'문항 '+seq:'',source,options.number?'원문 '+q.number+'번':''].filter(Boolean).join(' · ');
  if(line)labels.push({role:'source',text:line});
  if(row.printOccurrence)labels.push({role:'detail',text:row.wrongDay?'오답 기록 · '+row.wrongDay:'오답 기록 · 날짜 미상'});
  const themes=indexTheme?[indexTheme,...linked.filter(t=>t!==indexTheme)]:linked;
  const details=[];
  if(options.theme)details.push(...themes.map(t=>[t.number,t.title].filter(Boolean).join(' ')));
  if(options.bookPage)details.push(...themes.filter(t=>t.page).map(t=>t.path.split(' › ')[0]+' p.'+t.page));
  if(options.count)details.push('누적 오답 '+count+'회');
  if(details.length)labels.push({role:'detail',text:details.join(' · ')});
  if(options.memo && q.memo)labels.push({role:'memo',text:'메모 · '+q.memo});
  return labels;
}

// Old automatic rectangles can end at the next question number and include the
// following common passage. Carve that explicitly identified band out of the body.
function withoutPassages(region,passages){
  let strips=[region];
  for(const p of passages){
    if(p.page!==region.page||p.x>region.x+.00001||p.x+p.w<region.x+region.w-.00001)continue;
    strips=strips.flatMap(r=>{
      const start=Math.max(r.y,p.y),end=Math.min(r.y+r.h,p.y+p.h);
      if(end<=start+.00001)return [r];
      const result=[];
      if(start-r.y>.00001)result.push({...r,h:start-r.y});
      if(r.y+r.h-end>.00001)result.push({...r,y:end,h:r.y+r.h-end});
      return result;
    });
  }
  return strips;
}
export async function prepareWorkbook(archive,rows,filters,input,signal,progress,readFile=key=>get('files',key)){
  const reconstructed=!!filters.reconstructed&&rows.some(row=>examSource(row.doc));
  const examForm=(reconstructed||!!filters.training)&&filters.adminForm!==false;
  const options=printSettings(examForm?adminSettings:input),seen=new Set(),originalPages=new Map(),partsByDoc=new Map();
  const docs=new Map(archive.documents.map(d=>[d.id,d]));
  const resources=archive.officialPapers?.length?await (await import('./resource-store.js')).resourcesFor(archive):null;
  const tags=new Map((archive.bankTags||[]).map(t=>[t.id,t]));
  let unique=rows.filter(row=>{
    if(materialKind(row.doc)!=='문제지')return false;
    const key=workbookRowKey(row,resources,tags,filters.preserveSources);
    if(seen.has(key))return false;seen.add(key);return true;
  });
  const repaired=new Map(),instructions=new Map();
  if(options.mode!=='original'){
    const groups=new Map();
    for(const row of unique){
      if(!groups.has(row.doc.id))groups.set(row.doc.id,[]);
      groups.get(row.doc.id).push(row);
    }
    for(const group of groups.values()){
      const doc=group[0].doc;
      const repair=group.some(row=>needsRepair(regionRecord(doc,row.question)));
      const check=examSource(doc)&&(reconstructed||filters.training||officialPromptAreas(doc).size>0);
      if(!repair&&!check)continue;
      signal.throwIfAborted();
      const key=doc.hash+'#'+doc.count;
      let pdf;
      const open=async()=>pdf??=await openPdf(await readFile(doc.hash),undefined,signal);
      try{
        if(repair&&!repairedSources.has(key)){
          repairedSources.set(key,await detect(await open(),doc.count,{signal,progress}));
          if(repairedSources.size>2)repairedSources.delete(repairedSources.keys().next().value);
        }
        if(repair)repaired.set(doc.id,repairedSources.get(key));
        if(check)instructions.set(doc.id,await adminInstructions(doc,open,signal));
      }finally{await pdf?.destroy()}
    }
  }
  unique=unique.map(row=>{
    const previous=regionRecord(row.doc,row.question),next=repaired.get(row.doc.id)?.[row.question.number];
    const useRepair=needsRepair(previous)&&next?.regions.length,crop=useRepair?next:previous;
    const problem=options.mode!=='original'&&cropProblem(row.doc,row.question.number,crop,useRepair?repaired.get(row.doc.id):row.doc.detected);
    if(problem)throw Error(row.doc.title+' · 원문 '+row.question.number+'번 · '+problem);
    return {...row,question:{...row.question,regions:crop.regions||[],reviewed:crop.reviewed,regionVersion:crop.regionVersion,text:crop.text}};
  });
  if(resources)await (await import('./resource-store.js')).verifyPrintCrops(resources,unique,signal);
  // Only the existing administrative form detaches edge bands. Leave reading
  // crops intact, and never substitute a label for a required passage.
  if(instructions.size)unique=unique.map(row=>adminSubject(row.doc.subject)?withInstructions(row,instructions.get(row.doc.id)):row);
  const checkPrint=options.mode!=='original'&&(reconstructed||filters.training||filters.blindMock);
  if(checkPrint)unique=unique.map(row=>{
    const issues=new Set(),detected=repaired.get(row.doc.id)||row.doc.detected;
    return {...inspectPrintRow(row,detected,issues),issues};
  });
  if(options.order!=='current')unique=sortRows(unique,options.order);
  const themeFor=row=>row.linked.find(t=>filters.themeIds?.includes(t.id))||row.linked[0];
  if(options.sections)unique=[...unique].sort((a,b)=>{
    const label=r=>{const t=themeFor(r);return t?t.path+' '+(t.number||'')+' '+t.title:'\uffff'};
    return label(a).localeCompare(label(b),'ko',{numeric:true});
  });
  const {numbering}=filters;
  if(numbering)checkSessionOrder(numbering,unique.map(row=>row.doc.subject));
  const position=serial=>sessionPosition(numbering,unique.length,serial);
  // Inspect the final crops, including any shared reading restored by the
  // print checks. Only combine adjacent selections from the very same band.
  const headings=new Map();
  for(let i=0;i<unique.length&&instructions.size;i++){
    const row=unique[i],{doc}=row,info=instructions.get(doc.id);
    if(!info)continue;
    const text=missingInstruction(row.question,info);
    if(!text)continue;
    const key=regionId(doc.hash,info.areas.get(row.question.number));
    let end=i;
    while(examForm&&!row.printOccurrence&&end+1<unique.length){
      const next=unique[end+1];
      if(next.doc.id!==doc.id||next.printOccurrence||missingInstruction(next.question,info)!==text||
        regionId(doc.hash,info.areas.get(next.question.number))!==key)break;
      end++;
    }
    headings.set(i,end===i?{role:'instruction',text}:
      {role:'exam',text:'['+(position(i+1)?.number||i+1)+'~'+(position(end+1)?.number||end+1)+'] '+text});
    i=end;
  }
  const items=[],appendix=[],shared=new Set();
  function register(doc,r,flags={}){
    const part={doc:doc.id,hash:doc.hash,region:checkedRegion(r),...flags};
    if(!partsByDoc.has(doc.id))partsByDoc.set(doc.id,new Map());
    const pages=partsByDoc.get(doc.id);
    if(!pages.has(r.page))pages.set(r.page,[]);
    pages.get(r.page).push(part);return part;
  }
  const passagesByDoc=new Map(),knownShared=new Set(),owners=new Map();
  function mark(doc,r){
    const key=regionId(doc.hash,r);
    if(knownShared.has(key))return;
    knownShared.add(key);
    if(!passagesByDoc.has(doc.id))passagesByDoc.set(doc.id,[]);
    passagesByDoc.get(doc.id).push(r);
  }
  for(const doc of new Set(unique.map(row=>row.doc))){
    for(const q of Object.values(doc.detected||{}))if(!needsRepair(q))
      for(const r of q.regions||[])if(r.shared&&usableRegion(r))mark(doc,r);
  }
  for(const {doc,question} of unique){
    for(const r of question.regions){
      const key=regionId(doc.hash,r);
      if(!owners.has(key))owners.set(key,new Set());
      owners.get(key).add(question.id);
      if(r.shared)mark(doc,r);
    }
  }
  // Older manual crops had no shared flag. Every participant must also have a
  // distinct body, otherwise identical whole-page crops are ambiguous.
  const individualBodies=new Set(unique.filter(({doc,question})=>question.regions.some(r=>
    !r.shared&&owners.get(regionId(doc.hash,r)).size===1)).map(row=>row.id));
  for(const {doc,question} of unique)for(const r of question.regions){
    const ids=owners.get(regionId(doc.hash,r));
    if(ids.size>1&&[...ids].every(id=>individualBodies.has(id)))mark(doc,r);
  }
  const review=(filters.blindMock||filters.training)&&!numbering&&knownShared.size?reviewPassages(unique,knownShared):null;
  const passages=numbering?sessionPassageLabels(unique,position,knownShared):review?.labels;
  const totals=new Map();
  if(examForm)for(const {doc} of unique)totals.set(doc.subject,(totals.get(doc.subject)||0)+1);
  let lastTheme;
  for(const [i,row] of unique.entries()){
    const {question:q,doc}=row,t=themeFor(row), seq=i+1;
    if(!q.regions?.length)throw Error(doc.title+' '+q.number+'번의 영역을 지정하거나 미지정 문항 제외를 선택하세요.');
    if(options.mode!=='original'&&row.requiresPassage&&!row.containsPassage&&!row.instruction&&!q.regions.some(r=>knownShared.has(regionId(doc.hash,r))))
      throw Error(doc.title+' · 원문 '+q.number+'번의 공통 지문이 확인되지 않아요. 자료실에서 지문 영역을 확인해 주세요.');
    const exam=position(seq);
    const styled=examForm&&(examSource(doc)||!!filters.training);
    const subject=exam?.subject||((filters.subjectPages||examForm)?doc.subject:undefined);
    const labels=styled?[]:exam?[{role:'exam',text:exam.label}]:filters.blindMock?[{role:'exam',text:doc.subject+' · 문항 '+seq}]:labelsFor(row,options,seq,t);
    if(styled&&filters.topicPaper){
      const text=labelsFor(row,{source:true,number:true},seq,t)[0].text;
      labels.push({role:'topicSource',text});
    }
    if(passages?.has(i))labels.push({role:'exam',text:passages.get(i)});
    if(headings.has(i))labels.push(headings.get(i));
    if(options.sections&&(t?.id||'none')!==lastTheme){
      labels.unshift({role:'section',text:t?[t.number,t.title].filter(Boolean).join(' '):'테마 미분류'});lastTheme=t?.id||'none';
    }
    if(options.mode==='original'){
      for(const n of new Set(q.regions.map(r=>r.page))){
        const key=JSON.stringify([doc.hash,n,row.wrongSession||row.printOccurrence||'',subject]);
        if(originalPages.has(key)){originalPages.get(key).labels.push(...labels);continue}
        const item={id:key,subject,labels:[...labels],parts:[register(doc,{page:n,...fullPage},{wholePage:true})],full:true};
        items.push(item);originalPages.set(key,item);
      }
    }else{
      const parts=[];
      let firstBody=true;
      const isPassage=r=>knownShared.has(regionId(doc.hash,r));
      for(const r of [...q.regions.filter(isPassage),...q.regions.filter(r=>!isPassage(r))]){
        if(isPassage(r)){
          const key=JSON.stringify([regionId(doc.hash,r),row.wrongSession||row.printOccurrence||'',review?.starts.get(i)]);
          if(shared.has(key))continue;
          shared.add(key);
        }
        const trim=q.reviewed===false;
        for(const area of trim&&!isPassage(r)?withoutPassages(r,passagesByDoc.get(doc.id)||[]):[r]){
          const part=register(doc,area,{trim,shared:isPassage(r),measured:trim&&q.regionVersion===regionVersion});
          if(styled&&isPassage(r)&&!doc.scanned&&['국어','영어'].includes(doc.subject)){
            let end=i;
            const key=regionId(doc.hash,r);
            while(end+1<unique.length&&unique[end+1].doc.id===doc.id&&
              unique[end+1].question.regions.some(c=>regionId(doc.hash,c)===key))end++;
            part.range={original:q.number,first:exam?.number||seq,last:position(end+1)?.number||end+1};
          }
          if(firstBody&&!isPassage(r)){
            firstBody=false;
            if(options.serial&&(!doc.scanned||styled))part.renumber={from:q.number,to:exam?.number||seq};
            if(styled)part.examNumber=exam?.number||seq;
          }
          parts.push(part);
        }
      }
      if(firstBody)throw Error(doc.title+' · 원문 '+q.number+'번 본문 영역을 확인해 주세요.');
      const check=checkPrint?{issues:row.issues,label:exam?.label||seq+'번'}:undefined;
      const common=styled&&q.regions.find(isPassage);
      // A review can intentionally reuse the same passage in two separate runs.
      const passageGroup=common?(review?.starts.get(i)??regionId(doc.hash,common)):undefined;
      items.push({id:row.printOccurrence||q.id,subject,labels,parts,check,passageGroup,examCount:styled?totals.get(subject):undefined,...(exam?.number===1?{newPage:true}:{})});
    }
    if(options.answers&&q.solution&&(q.solution.text||q.solution.doc)){
      const label=[doc.title,'원문 '+q.number+'번',options.serial?'문항 '+seq:''].filter(Boolean).join(' · ');
      const entry={id:'answer-'+(row.printOccurrence||q.id),full:true,labels:[{role:'source',text:label}],parts:[]};
      if(q.solution.text)entry.labels.push({role:'memo',text:q.solution.text});
      if(q.solution.doc){
        const linked=docs.get(q.solution.doc);
        if(!linked)throw Error('연결된 해설 자료를 확인하세요.');
        entry.parts.push(register(linked,{page:q.solution.page,...fullPage},{wholePage:true}));
      }
      appendix.push(entry);
    }
  }
  if(appendix.length){appendix[0].newPage=true;appendix[0].labels.unshift({role:'section',text:'정답 및 해설'});items.push(...appendix)}
  const total=[...partsByDoc.values()].reduce((n,p)=>n+p.size,0);let done=0;
  for(const [docId,pages] of partsByDoc){
    signal.throwIfAborted();
    const pdf=await openPdf(await readFile(docs.get(docId).hash),undefined,signal);
    try{
      for(const [n,parts] of pages){
        signal.throwIfAborted();progress('원본 영역 확인',++done,total);
        if(n>pdf.numPages)throw Error(docs.get(docId).title+'의 '+n+'쪽을 확인하세요.');
        const page=await pdf.getPage(n);let pixels;
        const view=page.getViewport({scale:1});
        const sheet=sheetSize(options.orientation),sheetScale=Math.min(1,sheet.width/view.width,sheet.height/view.height)*options.scale/100;
        const printHeight=sheet.height-2*options.margin*MM-25;
        if(parts.some(p=>!p.wholePage&&(checkPrint||!p.measured||p.region.h*view.height*sheetScale>printHeight))){
          const canvas=await renderArea(page,fullPage,1.35,signal,1200000,pdf);
          try{pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)}finally{canvas.width=canvas.height=1}
        }
        for(const part of parts)measureArea(part,page,pixels);
        if(!view.rotation&&parts.some(p=>p.range)){
          const content=await textContent(page).catch(()=>null);
          if(content){
            const lines=joinPassageRanges(pageText(view,content));
            for(const part of parts)if(part.range)part.prefix=passageMarker(lines,part);
          }
        }
        page.cleanup();
      }
    }finally{await pdf.destroy()}
  }
  for(const pages of partsByDoc.values()){
    const lanes=new Map();
    for(const parts of pages.values())for(const part of parts){
      if(part.oneColumn||part.wholePage||part.width>part.pageWidth*.60)continue;
      const key=part.pageWidth+'x'+part.pageHeight;
      lanes.set(key,Math.max(lanes.get(key)||0,part.width));
    }
    for(const parts of pages.values())for(const part of parts){
      if(!part.oneColumn && !part.wholePage && part.width<=part.pageWidth*.60)part.laneWidth=lanes.get(part.pageWidth+'x'+part.pageHeight);
    }
  }
  await loadPrintFont(items.flatMap(item=>item.labels.map(label=>label.text)).join(' '));
  signal.throwIfAborted();
  const ctx=document.createElement('canvas').getContext('2d');
  const measure=(text,size)=>{ctx.font=size+'px '+printFont;return ctx.measureText(text).width};
  const references=options.serial?unique.map((r,i)=>(position(i+1)?.label||i+1)+' = '+[r.doc.year,r.doc.exam,r.doc.title,bookletLabel(r.doc.form),'원문 '+r.question.number+'번'].filter(Boolean).join(' · ')).join('\n'):'';
  const questionOrder=unique.map(r=>({doc:r.doc.id,number:r.question.number,...(r.printOccurrence?{occurrence:r.printOccurrence,wrongDay:r.wrongDay||'',wrongSession:r.wrongSession||''}:{})}));
  const subject=unique.every(row=>row.doc.subject===unique[0].doc.subject)?unique[0]?.doc.subject:null;
  const code=filters.paperCode||((reconstructed||filters.training)?paperCode(questionOrder,subject):'');
  const plan=(examForm?planPrintedExam:planWorkbook)(items,options,measure);
  return {options,code,reconstructed,topicPaper:!!filters.topicPaper,training:!!filters.training,plan,warnings:printWarnings(items),questionCount:unique.length,questionOrder,references};
}
