import {defaultSubjects,projectId,currentProfile,projects,writeProfile,activateProject} from './project-context.js';
import {download} from './backup.js';
import {action,esc,guard,modal,pick} from './ui.js';
export function projectTools(app,archive){
  const root=document.createElement('details');root.className='box';root.dataset.settingsPanel='projects';app.append(root);
  root.innerHTML='<summary>학습 프로젝트 · '+esc(currentProfile().name)+'</summary><div class="row">'+action('project-new','새 프로젝트')+action('project-edit','이름·과목 편집')+action('project-id','다른 기기로 프로젝트 정보 보내기')+action('project-open','프로젝트 정보 가져오기')+'</div><div class="project-list"></div>';
  const list=root.querySelector('.project-list');
  function render(){
    list.replaceChildren();for(const p of projects()){
      const row=document.createElement('div');row.className='row';
      const name=document.createElement('span');name.textContent=p.name+(p.id===projectId?' · 사용 중':'')+(p.archived?' · 보관됨':'');row.append(name);
      if(p.id!==projectId){const open=document.createElement('button');open.textContent='열기';open.onclick=()=>activateProject(p.id);row.append(open)}
      const archiveButton=document.createElement('button');archiveButton.textContent=p.archived?'보관 해제':'보관';archiveButton.onclick=guard(()=>{writeProfile({...p,archived:!p.archived});render()});row.append(archiveButton);list.append(row);
    }
  }
  render();
  function edit(create){
    const p=create?{id:crypto.randomUUID(),name:'',subjects:defaultSubjects}:currentProfile();
    const panel=modal('<h2>'+(create?'새 학습 프로젝트':'프로젝트 편집')+'</h2><label>이름<input id="profile-name" maxlength="80" value="'+esc(p.name)+'"></label><label>과목 (쉼표로 구분)<input id="profile-subjects" value="'+esc(p.subjects.join(', '))+'"></label>'+action('profile-save','저장'),{protectEdits:true});
    panel.querySelector('#profile-save').onclick=guard(()=>{
      const subjects=panel.querySelector('#profile-subjects').value.split(',').map(v=>v.trim()).filter(Boolean);
      const used=new Set([...archive.documents,...archive.books,...(archive.officialPapers||[])].map(x=>x.subject));
      if(!create&&p.subjects.some(s=>!subjects.includes(s)&&used.has(s)))throw Error('자료가 있는 과목의 이름은 먼저 자료의 과목을 변경한 뒤 수정하세요.');
      writeProfile({...p,name:panel.querySelector('#profile-name').value,subjects});activateProject(p.id);
    });
  }
  root.querySelector('#project-edit').onclick=()=>edit(false);root.querySelector('#project-new').onclick=()=>edit(true);
  root.querySelector('#project-id').onclick=()=>download(new Blob([JSON.stringify({format:'yu-study-project',version:1,profile:currentProfile()})],{type:'application/json'}),'Yu-study-project.json');
  root.querySelector('#project-open').onclick=guard(async()=>{
    const [f]=await pick('.json');if(!f)return;const data=JSON.parse(await f.text());
    if(data.format!=='yu-study-project'||data.version!==1||!data.profile)throw Error('프로젝트 정보 JSON을 선택하세요.');
    const known=projects().find(p=>p.id===data.profile.id);
    if(!known)writeProfile(data.profile);
    else writeProfile({...known,subjects:[...new Set([...known.subjects,...data.profile.subjects])]});
    activateProject(data.profile.id);
  });
}
