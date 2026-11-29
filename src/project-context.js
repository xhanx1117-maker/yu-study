const catalogKey='yu-study:projects:v1',currentKey='yu-study:active-project';
export const defaultSubjects=['국어','영어','행정법','행정학'];
const fallback={id:'default',name:'9급 일반행정',subjects:defaultSubjects,archived:false};
let local;
try{local=globalThis.localStorage}catch{}
export function projects(){
  if(!local)return [fallback];
  const raw=local.getItem(catalogKey);
  if(!raw)return [fallback];
  const list=JSON.parse(raw);
  if(!Array.isArray(list)||!list.some(p=>p.id==='default')||list.some(p=>!validProfile(p)))throw Error('프로젝트 목록을 읽을 수 없습니다. 기기 저장 공간을 확인하세요.');
  return list;
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function validProfile(p){
  return p&&(p.id==='default'||uuid.test(p.id))&&typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=80&&
    Array.isArray(p.subjects)&&p.subjects.length>0&&p.subjects.length<=100&&p.subjects.every(s=>typeof s==='string'&&s.trim()&&s.length<=40&&!/[<>"'&]/.test(s))&&new Set(p.subjects).size===p.subjects.length;
}
export const projectId=projects().find(p=>p.id===local?.getItem(currentKey))?.id||'default';
export const currentProfile=()=>projects().find(p=>p.id===projectId);
export function writeProfile(profile){
  if(!validProfile(profile))throw Error('프로젝트 이름과 과목명을 확인하세요. 중복 과목은 한 번만 입력하세요.');
  const list=projects(),i=list.findIndex(p=>p.id===profile.id);
  const next={id:profile.id,name:profile.name.trim(),subjects:[...profile.subjects],archived:Boolean(profile.archived)};
  if(i<0)list.push(next);else list[i]=next;
  local.setItem(catalogKey,JSON.stringify(list));return next;
}
export function activateProject(id){
  if(!projects().some(p=>p.id===id))throw Error('이 기기에 등록되지 않은 프로젝트입니다.');
  local.setItem(currentKey,id);location.reload();
}
export const databaseName=projectId==='default'?'yu-study-archive':'yu-study-project-'+projectId;
