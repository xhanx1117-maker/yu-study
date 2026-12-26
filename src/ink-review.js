import {pencilSaved} from './ink-store.js';
import {resultMarks} from './ink-grade.js';
import {knownTargets} from './ink-targets.js';
import {originalTiles,originalOverlay,findFrames} from './ink-original.js';
import {icon} from './interface.js';

const cache=new WeakMap();
function records(prefs,key,load){
  const last=cache.get(prefs);
  if(last?.key===key)return last.data;
  const data=load();
  cache.set(prefs,{key,data});
  return data;
}
function intersects({points:p},r){
  for(let i=0;i<p.length;i+=2){
    const x=p[i]/10000,y=p[i+1]/10000;
    if(x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h)return true;
    // The endpoints of a long straight line may both be outside the crop.
    if(i&&Math.max(x,p[i-2]/10000)>=r.x&&Math.min(x,p[i-2]/10000)<=r.x+r.w&&
         Math.max(y,p[i-1]/10000)>=r.y&&Math.min(y,p[i-1]/10000)<=r.y+r.h)return true;
  }
  return false;
}

export async function reviewInk(anchor,row,prefs,archive,source){
  const {doc,number}=row,{paper,topic}=source;
  const present=()=>anchor?.isConnected&&!prefs.signal.aborted;
  if(!present())return;
  const round=paper&&archive.sessions.find(a=>a.id===paper&&a.doc===doc.id&&a.kind!=='worksheet');
  if(paper&&!round)return;
  const id=topic||paper,scope=topic?number:0;
  const rows=await records(prefs,JSON.stringify([id,doc.hash,scope]),()=>pencilSaved(id,doc.hash,scope));
  if(!present()||!rows.length&&!(topic&&source.mark?.pencil))return;
  const rec=rows.find(r=>!r.page);
  const mark=topic?source.mark:rec&&resultMarks(rec,round.grading)[number];
  if(!mark?.choice&&!mark?.doubt&&!rows.some(r=>r.strokes?.length))return;
  if(!mark?.choice&&!mark?.doubt&&!topic){
    const idx=await knownTargets(doc);
    if(idx){
      const frames=await findFrames(row,idx,prefs.signal);
      if(!frames.some(f=>rows.find(r=>r.page===f.page)?.strokes?.some(s=>intersects(s,f))))return;
    }
  }
  if(!present())return;
  const details=document.createElement('details');
  details.className='ink-look';
  const label=rows.some(r=>r.strokes?.length)?'내 필기 보기':'내 답안 보기';
  details.innerHTML='<summary>'+icon('marker',15)+label+icon('chevron',14)+'</summary><div></div>';
  const content=details.lastElementChild;
  if(rec?.manual?.includes(number)&&rec.grade===round?.grading?.revision){
    const hint=document.createElement('small');hint.className='sub';
    hint.textContent='이번 회차에서 직접 대조한 정답 기준';
    content.before(hint);
  }
  let painting;
  function drop(){painting?.abort();painting=null;content.replaceChildren()}
  details.addEventListener('release-ink',drop);
  details.ontoggle=async()=>{
    if(!present())return;
    prefs.inkOpen=details.open;
    if(!details.open){drop();return}
    const job=painting=new AbortController();
    content.textContent='필기 불러오는 중…';
    try{
      const {tiles}=await originalTiles(row,job.signal,job.signal);
      if(!present()||job.signal.aborted)return;
      for(const tile of tiles){
        const strokes=rows.find(r=>r.page===tile.page)?.strokes||[];
        originalOverlay(tile,strokes,mark?{[number]:mark}:{},topic?!source.preview:!!round.grading?.confirmed,!!topic);
      }
      content.className='ink-preview';
      content.replaceChildren(...tiles.map(t=>t.host));
    }catch{
      if(!job.signal.aborted&&present())content.textContent='원본 PDF를 열 수 없어 필기를 표시하지 못했어요.';
    }
  };
  anchor.after(details);
  if(prefs.inkOpen)details.open=true;
}
