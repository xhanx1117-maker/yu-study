import {transaction,get} from './db.js';
import {resourcesFor} from './resource-store.js';
import {nextPapers} from './next-paper.js';
import {registerBankPaper} from './official-bank.js';
import {esc,guard} from './ui.js';
import {download} from './backup.js';
import {materialIndex} from './materials.js';
import {paperDisplayTitle} from './library-labels.js';

export async function mountNext(box,s,source,open){
  const [index,keys]=await Promise.all([resourcesFor(s),transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done))]);
  if(!box.isConnected)return;
  const papers=[...s.documents,...index.virtual],files=new Set(keys),groups=materialIndex(papers);
  const preference='yu-next-paper-expanded';
  let expanded=localStorage.getItem(preference)==='1',more=false;
  const rankings=new Map();
  function draw(){
    if(!rankings.has(expanded))rankings.set(expanded,nextPapers(s,source,papers,files,index,{expanded}));
    const ranked=rankings.get(expanded);
    box.innerHTML='<div class="toolbar"><h3>'+esc(source.subject)+' · 다음 시험지</h3><label><input type="checkbox" data-scope '+(expanded?'checked':'')+'> 다른 시험 포함</label></div>'+
      ranked.slice(0,more?3:1).map(({d,status,matches,notes},i)=>{
      const group=groups.groupFor(d.id),p=index.paperFor(d);
      return '<article class="reading-note"><small>'+(i?'대안':'주추천')+' · '+esc(status)+'</small><h3>'+esc(paperDisplayTitle(d))+'</h3><p>'+esc([d.form&&d.form+'형',d.round&&'제'+d.round+'회',d.date,d.count+'문항',p?.answerHash||group?.answers.length?'정답 자료 보유':'정답 보유 미확인',notes?'텍스트 해설 '+notes+'문항':group?.solutions.length?'해설 PDF 보유':'텍스트 해설 미등록'].filter(Boolean).join(' · '))+'</p><p>'+esc(matches?'최근 오답 테마가 연결된 '+matches+'문항을 복습할 수 있어요.':expanded?'선택한 범위에서 같은 과목의 원본 PDF를 열 수 있어요.':'국가직·지방직·서울시 9급 범위의 같은 과목 기출이에요.')+'</p><div class="row"><button data-open="'+i+'">시험지 열기</button><button data-pdf="'+i+'">인쇄용 원본 PDF 저장</button></div></article>'}).join('')+
      (!ranked.length?'<p class="sub">현재 범위에서 방금 푼 시험을 제외하면 이 기기에 열 수 있는 같은 과목 원본이 없습니다.</p>':'')+
      (ranked.length>1?'<button data-more>'+ (more?'대안 접기':'다른 추천 보기')+'</button>':'');
    box.onchange=e=>{if(e.target.matches('[data-scope]')){expanded=e.target.checked;localStorage.setItem(preference,expanded?'1':'0');more=false;draw()}};
    box.onclick=guard(async e=>{const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-more')){more=!more;draw();return}
      const item=ranked[Number(b.dataset.open??b.dataset.pdf)];if(!item)return;
      if(b.hasAttribute('data-open'))return open(item.d.bankOnly?await registerBankPaper(index.paperFor(item.d)):item.d.id);
      const blob=await get('files',item.d.hash);if(!blob)throw Error('원본 PDF를 찾을 수 없습니다.');download(blob,item.d.filename||item.d.title+'.pdf');
    });
  }
  draw();
}
