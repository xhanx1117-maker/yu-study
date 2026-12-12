import {libraryExamCategory,isCourtExam} from './library-labels.js';

// Navigation snapshots are synchronous, even before the catalogue has been opened.
export const defaults={subject:'',year:'',category:'',exam:'',query:'',grade:'',question:'',questionDraft:null,questionView:'questions',questionSelected:[],questionOnly:false,trash:false,files:false,hiddenOnly:false,kind:'문제지',page:0,filterOpen:false};
export const filters={...defaults};
export const returnViews={trash:null,files:null};
export function leaveLibraryTrash(){if(filters.trash)restoreLibrary(returnViews.trash?.view||defaults);return returnViews.trash?.y||0}
export function resetLibrary(subject='',kind='문제지'){
  returnViews.files=null;
  Object.assign(filters,defaults,{subject,kind,files:kind!=='문제지'});
}
export const librarySnapshot=()=>({...filters});
export function restoreLibrary(view){
  for(const key of Object.keys(defaults))filters[key]=view?.[key]??defaults[key];
  clearLegacyCategory(filters);
  if(!filters.trash&&view?.files===undefined&&filters.kind!=='문제지')filters.files=true;
  if(!filters.files&&!filters.trash)filters.kind='문제지';
}
export function clearLegacyCategory(f){
  if(f.category==='법원')f.category='';
  if(f.category==='국가·지방·서울시'){
    const group=libraryExamCategory({exam:f.exam});
    f.category=['국가직','서울시','지방직'].includes(group)?group:'';
  }
  if(isCourtExam({exam:f.exam}))f.exam='';
}
