import {state,change} from './db.js';
import {modal,guard} from './ui.js';
import {reviewedThemes} from './reviewed-themes.js';

export function importReviewedThemes(){
  const panel=modal('<h2>검증 테마 가져오기</h2><label>테마 분류 JSON<input type="file" accept=".json,application/json"></label><p role="status"></p><button class="primary" data-apply hidden>빈 분류에 적용</button>');
  const file=panel.querySelector('input'),status=panel.querySelector('[role=status]'),apply=panel.querySelector('[data-apply]');
  let preview,sequence=0;
  const summary=r=>'전체 '+r.total+'문항 · 문제은행 새 분류 '+r.bank+'개 · 기존 문항 소급 '+r.wrong+'개 · 기존 은행 분류 보존 '+r.preserved+'개 · 기존 문항 분류 우선 '+r.localProtected+'개 · 시험지·목차 확인 필요 '+r.unavailable+'개';
  file.onchange=guard(async()=>{
    const current=file.files[0],token=++sequence;preview=null;apply.hidden=true;status.textContent='';
    if(!current)return;
    if(current.size>12*1024*1024)throw Error('테마 분류 JSON은 12 MB까지 지원합니다.');
    const pkg=JSON.parse(await current.text()),r=reviewedThemes(await state(),pkg);
    if(!panel.isConnected||sequence!==token)return;
    preview=pkg;status.textContent=summary(r);apply.hidden=!(r.bank||r.wrong);
  });
  apply.onclick=guard(async()=>{
    if(!preview||apply.disabled)return;
    apply.disabled=file.disabled=true;
    let result;
    try{
      await change(s=>{result=reviewedThemes(s,preview,true)});
      preview=null;status.textContent='적용 결과 · '+summary(result);apply.hidden=true;
    }finally{apply.disabled=file.disabled=false}
  });
}
