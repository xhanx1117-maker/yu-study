import {esc} from './ui.js';
import {defaults,parseDraft,normalize,freshRevision,reviseRun} from './recall-model.js';
import {topicName} from './guide-catalog.js';
import {icon} from './interface.js';

function topicOptions(ctx,subject,active){
  return '<option value="">연결 안 함</option>'+[...ctx.topics.values()].filter(t=>t.subject===subject).map(t=>
    '<option value="'+t.id+'"'+(active===t.id?' selected':'')+'>'+esc(topicName(t))+'</option>').join('');
}
const field=(label,body)=>'<label>'+label+body+'</label>';
const select=(key,items,value)=>'<select name="'+key+'">'+Object.entries(items).map(([id,title])=>
  '<option value="'+id+'"'+(id===value?' selected':'')+'>'+esc(title)+'</option>').join('')+'</select>';
const area=(name,value,max,rows,placeholder)=>'<textarea name="'+name+'" rows="'+rows+'" maxlength="'+max+
  '" placeholder="'+esc(placeholder)+'">'+esc(value)+'</textarea>';
const formEnd=title=>'<div class="rc-submit"><button type="submit" class="primary">'+title+'</button></div></form>';
export function renderForm(ctx,view){
  const {main,deck,visible}=ctx;
  if(view.page==='settings'){
    const {limits,retention}=deck.settings||defaults;
    main.innerHTML='<form class="rc-form"><h3>하루 신규 카드</h3><div class="rc-fields">'+
      visible.map(s=>field(s,'<input type="number" name="'+s+'" value="'+limits[s]+'" min="0" max="100" step="1" inputmode="numeric" required>')).join('')+
      '</div><p>과목마다 0~100개를 정할 수 있어요. 복습할 시각이 된 카드는 모두 먼저 나와요.</p>'+
      '<h3>목표 기억 유지율</h3>'+field('다음 복습 때 기억할 목표 비율 (%)',
      '<input type="number" name="retention" min="80" max="97" value="'+retention+'" inputmode="numeric" required>')+
      '<p>80~97% · 기본 90%. 높일수록 더 자주 복습해요. 다음 평가부터 적용돼요.</p>'+
      '<p>FSRS로 복습 간격을 계산해요. 새 카드는 한국 시간 자정에 다시 배정하고, 분 단위 복습은 해당 시각에 열려요.</p>'+
      formEnd('설정 저장');
    return;
  }
  if(view.page==='report'){
    main.innerHTML='<form class="rc-form"><h3>확인이 필요한 카드</h3><p>이 카드는 복습에서 빠지고 암기 홈의 보류 목록에 남아요. 메모는 내 학습 자료에만 저장돼요.</p>'+
      field('오류 메모 (선택)',area('report',ctx.index.stored.get(view.id)?.report,500,4,'정오 판정, 법령 변경, 근거 위치 등'))+
      formEnd('메모하고 보류');
    return;
  }
  const d=view.draft||{},subject=d.subject||view.subject||visible[0];
  main.innerHTML='<form class="rc-form"><div class="rc-fields">'+field('과목',select('subject',Object.fromEntries(visible.map(s=>[s,s])),subject))+
    field('형식',select('kind',{short:'단답형',cloze:'빈칸형'},d.kind||'short'))+'</div>'+
    '<label><span data-field-label>질문</span>'+area('front',d.front,750,3,'카드 앞면에 표시할 내용')+'</label>'+
    '<div class="rc-cloze"><button type="button" data-act="blank">'+icon('marker',15)+' 선택한 말 가리기</button><p>가릴 말을 선택하거나 [[정답]]처럼 묶어 주세요.</p></div>'+
    field('정답',area('answer',d.kind==='cloze'?'':d.answer,750,2,'기억할 답'))+
    field('추가 설명 (선택)',area('extra',d.extra,1200,3,'헷갈리는 이유나 기억할 근거'))+
    field('필기노트 테마 (선택)','<select name="topic">'+topicOptions(ctx,subject,d.topic)+'</select>')+
    (d.id?'<p>질문·정답·과목을 바꾸면 이 카드의 복습 일정이 처음부터 시작돼요.</p>':'')+
    formEnd(d.id?'수정 저장':'카드 추가');
  const fields=main.querySelector('form').elements;
  fields.subject.onchange=()=>{fields.topic.innerHTML=topicOptions(ctx,fields.subject.value)};
  const update=()=>{
    const cloze=fields.kind.value==='cloze';
    main.querySelector('[data-field-label]').textContent=cloze?'빈칸으로 만들 문장':'질문';
    main.querySelector('.rc-cloze').hidden=!cloze;
    fields.answer.closest('label').hidden=cloze;
  };
  fields.kind.onchange=update;update();
}

export function formChange(ctx,v,form){
  const {deck}=ctx,input=Object.fromEntries(new FormData(form));
  if(v.page==='settings'){
    const limits={...(deck.settings||defaults).limits};
    for(const s of ctx.visible)limits[s]=Number(input[s]);
    return {...deck,settings:{limits,retention:+input.retention,...freshRevision(deck.settings)}};
  }
  const data=parseDraft(input),old=v.draft?.id&&ctx.index.stored.get(v.draft.id);
  if(deck.cards.some(c=>!c.removed&&c.id.startsWith('mine-')&&c.id!==old?.id&&c.subject===data.subject&&
      normalize(c.front)===normalize(data.front)&&normalize(c.answer)===normalize(data.answer)))throw Error('같은 질문과 정답이 이미 있어요.');
  const changed=!old||['front','answer','kind','subject'].some(k=>old[k]!==data[k]);
  const base=changed?{id:old?.id||'mine-'+crypto.randomUUID(),created:Date.now(),log:[],priority:0}:old;
  const next={...base,...data,...freshRevision(old)};
  if(old?.hold){next.hold=old.hold;next.report=old.report}
  return {...deck,cards:old?deck.cards.map(c=>c.id===old.id?next:c):[...deck.cards,next],
    run:reviseRun(deck.run,next.id,changed?null:next.revision)};
}
