import {$,esc,options,modal,guard} from './ui.js';
import {answerStates,errorReasons} from './paper-grading.js';

export function editMark(n,current,save){
  const initial=current||{state:'미채점',reason:'',choice:0,note:''};
  const panel=modal('<h2>'+n+'번 채점 기록</h2><div class="filter-grid"><label>채점 상태<select id="mark-state">'+options(answerStates,initial.state)+
    '</select></label><label>내가 고른 선지<select id="mark-choice"><option value="0">기록 안 함</option>'+
    Array.from({length:5},(_,i)=>'<option value="'+(i+1)+'" '+(initial.choice===i+1?'selected':'')+'>'+(i+1)+'번</option>').join('')+
    '</select></label></div><label>오답 원인<select id="mark-reason"><option value="">기록 안 함</option>'+
    options(errorReasons,initial.reason)+'</select></label><label>메모<textarea maxlength="2000" id="mark-note">'+esc(initial.note)+
    '</textarea></label><button class="primary" id="mark-apply">이 문항 저장</button>',{protectEdits:true});
  $('#mark-apply',panel).onclick=guard(async()=>{
    const value={state:$('#mark-state').value,choice:Number($('#mark-choice').value),reason:$('#mark-reason').value,note:$('#mark-note').value.trim()};
    await save(value);$('#modal').close();
  });
}
