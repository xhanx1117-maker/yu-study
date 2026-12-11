import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companionButtons} from '../src/material-ui.js';

test('reader omits the unlinked explanation review but keeps linked files and the library review',()=>{
  const paper={id:'paper',type:'시험지'};
  const group={paper,answers:[{id:'answer',type:'정답지'}],solutions:[],status:{solutions:{state:'후보 검토'}}};
  const reader=companionButtons(group,paper.id,true);
  assert.match(reader,/id="open-answer"/);
  assert.doesNotMatch(reader,/해설지 연결 검토/);
  assert.match(companionButtons(group),/data-link-review="paper"/);
  const linked={...group,solutions:[{id:'solution',type:'해설지'}]};
  assert.match(companionButtons(linked,paper.id,true),/data-open-material="solution"/);
});
