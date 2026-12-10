import {state,change,get,hash} from './db.js';
import {modal,guard} from './ui.js';
import {readBookletPackage,matchingBookletPairs,verifyBookletFiles,mergeBookletPairs} from './booklet-catalog.js';

export function importVerifiedBooklets(onApplied){
  const panel=modal('<h2>검증 책형 가져오기</h2><label>검증 책형 JSON<input type="file" accept=".json,application/json"></label><p role="status"></p><button data-apply-booklets class="primary" hidden>확인된 책형 적용</button>');
  const file=panel.querySelector('input'),status=panel.querySelector('[role=status]'),apply=panel.querySelector('button');
  let ready=[],sequence=0;
  file.onchange=guard(async()=>{
    const token=++sequence,selected=file.files[0];ready=[];apply.hidden=true;status.textContent='';
    if(!selected)return;
    if(selected.size>8*1024*1024)throw Error('책형 JSON은 8 MB까지 지원합니다.');
    status.textContent='문제지·정답·문항 파일 확인 중…';
    try{
      const pairs=readBookletPackage(JSON.parse(await selected.text())),s=await state();
      const verified=await verifyBookletFiles(s.officialPapers,pairs,async key=>{
        const blob=await get('files',key);return !!blob&&await hash(blob)===key;
      });
      if(sequence!==token||!panel.isConnected)return;
      const old=s.verifiedBookletPairs||[],newCount=mergeBookletPairs(old,verified).length-old.length;
      status.textContent='파일 '+pairs.length+'쌍 · 원본 확인 '+verified.length+'쌍 · 신규 '+newCount+'쌍 · 원본 확인 필요 '+(pairs.length-verified.length)+'쌍';
      ready=verified;apply.hidden=!newCount;
    }catch(error){if(sequence===token)status.textContent=error.message}
  });
  apply.onclick=guard(async()=>{
    if(!ready.length||apply.disabled)return;
    file.disabled=apply.disabled=true;
    try{
      let merged,added;
      await change(s=>{
        const old=s.verifiedBookletPairs||[],current=matchingBookletPairs(s.officialPapers,ready);
        merged=mergeBookletPairs(old,current);added=merged.length-old.length;s.verifiedBookletPairs=merged;
      });
      onApplied(merged);apply.hidden=true;ready=[];status.textContent='책형 '+added+'쌍을 자료실에 적용했습니다.';
    }finally{file.disabled=apply.disabled=false}
  });
}
