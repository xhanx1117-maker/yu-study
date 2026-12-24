import {readingParts} from './official-shared-prompts.js';
import {esc} from './ui.js';
import {displayedAnswer,explanationView,answerWarnings,studyText,answerHeading} from './explanation-presentation.js';
import {splitLocalChoices} from './library-question-search.js';
import {sourceHtml} from './question-markup.js';

// Preserve the source numbering, even when only the stem or a sparse set of
// choices survived extraction. Never shift a later option to fill a gap.
function originalChoices(parts,notes){
  const bank=parts?.slice(3)||[];
  const saved=notes.map(n=>n.originalChoices).filter(Array.isArray);
  const count=Math.max(bank.length,...saved.map(c=>c.length));
  return Array.from({length:count},(_,i)=>bank[i]||saved.find(c=>c[i])?.[i]);
}

export function originalQuestionHtml(parts,notes,visualNumber,source){
  if(source)parts=readingParts(source.doc,source.number,parts,source.paperHash);
  const hasRegions=notes.some(n=>n.originalRegions?.length);
  const stem=parts.slice(0,3).filter(Boolean).map(t=>'<div class="source-block">'+sourceHtml(t,hasRegions)+'</div>').join('');
  const choices=originalChoices(parts,notes);
  return '<article class="question-read">'+stem+'<ol>'+choices.map((t,i)=>t?'<li value="'+(i+1)+'">'+sourceHtml(t)+'</li>':'').join('')+'</ol>'+
    (visualNumber?'<button data-original-number="'+esc(visualNumber)+'">그림·표가 있는 원본 열기</button>':'')+'</article>';
}

// Only treat an entire set of short, explicit combinations as combinations.
// Keep each option's recorded verdict separate from the official answer number.
function hasCombinations(choices){
  const combinations=choices.filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim());
  const term=/(?:[ㄱ-ㅎ㉠-㉭]|\([가나다라마바사아자차카타파하]\))/gu;
  return combinations.length>=2 && combinations.every(value=>
    (value.match(term)||[]).length>0 && !value.replace(term,'').replace(/[\s,，·ㆍ+＋와과및]/gu,'')) &&
    combinations.some(value=>(value.match(term)||[]).length>1);
}

export function optionList(v,combined){
  const rows=v.options.map(o=>{
    const verdict=o.ox==='O'?'옳은 진술':o.ox==='X'?'틀린 진술':o.ox;
    return '<li data-option="'+esc(o.number)+'"><div class="option-verdict"><span>'+esc(o.number)+'.</span><b data-verdict="'+esc(o.ox)+'" aria-label="'+esc(verdict)+'">'+esc(o.ox)+'</b></div>'+
      '<div class="option-content"><p>'+esc(o.reason||'해설 미등록')+'</p></div></li>';
  });
  return rows.length?'<details open class="reading-options"><summary>선지별 해설</summary>'+
    (combined?'<p class="reading-combination">O/X는 각 선택지 조합에 대한 판단입니다.</p>':'')+
    '<ol role="list">'+rows.join('')+'</ol></details>':'';
}

// Render only explicitly dated updates. Never turn a historic answer or a
// generic "needs review" message into advice about the current rule.
export function ruleUpdate(view){
  const current=view.law?.find(line=>line.startsWith('현행·검토 기준 · '));
  const match=current?.match(/^현행·검토 기준 · (20\d{2}\. \d{1,2}\. \d{1,2}\.) 기준 · (.+)$/u);
  if(!match)return '';
  return '<aside class="reading-update"><strong>'+esc(match[1])+' 기준</strong><p>'+esc(match[2])+'</p></aside>';
}

function renderNote(v,combined){
  const options=optionList(v,combined);
  return '<article class="reading-note explanation-note"><header class="reading-concept"><small>핵심 개념</small><h3>'+esc(v.title)+'</h3></header>'+
    (v.body?'<div class="reading-block"><h4>정답 근거</h4><p class="reading-reason">'+esc(v.body)+'</p></div>':'')+
    ruleUpdate(v)+options+(v.takeaway?'<div class="reading-block"><h4>핵심 정리</h4><p>'+esc(v.takeaway)+'</p></div>':'')+
    (v.law.length?'<details class="reading-law"><summary>출제 당시와 기준일</summary>'+v.law.map(t=>'<p>'+esc(t)+'</p>').join('')+'</details>':'')+
    '</article>';
}

export function readingContent(question,notes,{parts=question?.parts,text=''}={}){
  const originals=originalChoices(parts,notes);
  const choices=originals.some(Boolean)?originals:splitLocalChoices(text).choices;
  const {value,label,numbers,evidence}=displayedAnswer(question,notes);
  const answer=numbers.length?numbers.map(n=>'<b class="correct-number">'+n+'</b>').join(' · '):esc(value);
  const combined=hasCombinations(choices);
  const combinations=combined&&numbers.length?numbers.map(n=>choices[Number(n)-1]).filter(Boolean):[];
  const final=['공식 정답','공개 정답','공식 최종 정답','출제 당시 정답 · 원본 대조'].includes(label);
  const warnings=(evidence?'<p class="sub" data-original-warning>원문 확인 · '+esc(studyText(evidence.warning))+'</p>':'')+
    answerWarnings(question,notes,{screen:true}).map(text=>'<p class="sub reading-warning">'+esc(text)+'</p>').join('');
  return {combined,combinations,final,heading:final?'정답':answerHeading(label),answer,numbers,warnings,
    views:notes.map(n=>explanationView(n))};
}

export function readingHtml(question, notes, emptyState, {original=true,originalContent=null,parts=question?.parts,text=''}={}){
  const personal=notes.find(n=>n.personalExplanation);
  const {answer,combinations,combined,final,heading,warnings,views}=readingContent(question,notes,{parts,text});
  const regions=original&&personal?.sourceFileHash&&personal.originalRegions?.length?
    '<div class="crops" data-reading-original role="status">원본을 불러오는 중…</div>':'';
  const source=originalContent!==null?'<details class="reading-original"><summary>원본 문제 보기</summary>'+originalContent+regions+'</details>':
    regions?'<details class="reading-original" open><summary>원본 지문·그림</summary>'+regions+'</details>':'';
  return source+'<div class="reading-answer" data-key-grade="'+(final?'final':'other')+'"><strong>'+esc(heading)+'</strong> '+answer+
    (combinations.length?'<span class="reading-final-combination">'+combinations.map(esc).join(' / ')+'</span>':'')+'</div>'+warnings+
    (views.length?views.map(v=>renderNote(v,combined)).join(''):'<p class="sub">'+esc(emptyState)+'</p>');
}

export async function paintReadingOriginal(root,notes){
  const box=root.querySelector('[data-reading-original]');
  if(!box)return;
  const note=notes.find(n=>n.personalExplanation&&n.originalRegions?.length);
  if(!note)return;
  let pdf;
  try{
    const [{get},{openPdf,paint}]=await Promise.all([import('./db.js'),import('./pdf.js')]);
    const file=await get('files',note.sourceFileHash);
    if(!box.isConnected)return;
    if(!file)throw Error('보관된 원본 PDF를 확인하세요.');
    pdf=await openPdf(file);
    for(const region of note.originalRegions){
      if(!box.isConnected)return;
      if(region.page>pdf.numPages)throw Error('원본 PDF의 쪽 번호를 확인하세요.');
      const canvas=document.createElement('canvas');
      await paint(pdf,region.page,canvas,1450,region);
      if(!box.isConnected){canvas.width=canvas.height=1;return}
      if(!box.querySelector('canvas'))box.replaceChildren();
      canvas.setAttribute('aria-label','문제 원본 '+region.page+'쪽 지문·그림');box.append(canvas);
    }
  }catch(error){if(box.isConnected)box.textContent=error.message||'원본 PDF를 확인하세요.'}
  finally{if(pdf)await pdf.destroy()}
}
export function explanationState(index,d,group,manual){
  if(group?.status?.solutions?.needsReview)return '해설 연결 확인 · '+group.status.solutions.reason;
  if(manual||group?.solutions?.length)return '해설 PDF 보유 · 문항별 텍스트 변환 필요';
  if(index.holds.has(d.id))return '시험·책형 대응 검토 필요';
  return '해설 자료 미보유';
}
