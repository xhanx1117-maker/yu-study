const icons={
  topicPages:'M12 6C9 3.8 5.2 3.6 2.5 4.5V19C5.3 18 9 18.3 12 20.1C15 18.3 18.7 18 21.5 19V4.5C18.8 3.6 15 3.8 12 6V20 M6 8.3l2.8.7 M6 12l2.8.7',
  nextSet:'M4.5 4.5h11a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z M7 2h11.5a3 3 0 0 1 3 3v12 M6 13h8 M11 10l3 3-3 3',
  diagnosisChart:'M3 18.5h18 M5 15v-2.5 M10 15V9 M15 15v-4 M20 15V5.5 M3.5 8.5 9.7 3.8 15 6l4.5-3.5',
  mockSheet:'M6 2.5h12a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z M8.1 8h.2 M8.1 12h.2 M8.1 16h.2 M12 8h4 M12 12h4 M12 16h3',
  marker:'m5 13 9-9a2.1 2.1 0 0 1 3 0l3 3a2.1 2.1 0 0 1 0 3l-9 9-6-6Zm1 1-3 5 2 2 5-3m2 3h9',
  file:'M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M14 3v6h5 M9 13h6 M9 17h4',
  bookmark:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
  calendar:'M7 3v4 M17 3v4 M3 10h18 M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M8 15h2',
  check:'m5 12 5 5 9-10',
  back:'m14.5 5-7 7 7 7',
  chevron:'m9 5 7 7-7 7',
  plus:'M5 12h14 M12 5v14',
  home:'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  library:'M4 4h4v16H4z M11 4h3v16h-3z M16 5l3-1 4 15-3 1z',
  notebook:'M4 4h11a3 3 0 0 1 3 3v3 M4 4v15h10 M4 7H2 M4 12H2 M15 17l2 2 5-6',
  history:'M3 10a9 9 0 1 1 2 8 M3 4v6h6 M12 7v5l4 2',
  settings:'M5 5v14 M12 5v14 M19 5v14 M2 9h6 M9 15h6 M16 8h6',
  review:'M4 5h10l4 4v4 M4 5v15h8 M8 10h5 M8 14h3 M15 18l2 2 5-6',
  weak:'M3 20V5 M3 20h18 M7 15l4-5 4 2 6-7',
  expand:'M9 4H4v5 M15 4h5v5 M20 15v5h-5 M4 15v5h5',
  contract:'M4 9h5V4 M20 9h-5V4 M15 20v-5h5 M9 20v-5H4',
  stopwatch:'M9 2h6 M12 2v3 M18 7l2-2 M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M12 13l3-4',
  panel:'M4 4h16v16H4z M14 4v16 M17 8v1 M17 12v1',
  print:'M7 8V3h10v5 M6 17H3V9h18v8h-3 M7 14h10v7H7z M17 11h1',
  shuffle:'M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-2 4-3m4-6c1-2 2-3 4-3h3m-3-3 3 3-3 3',
  cards:'M3 8h15v12H3z M7 4h14v12',
  mock:'M5 4h14v16H5z M9 9h6 M9 13h6',
  search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  arrow:'M4 12h15 M14 6l6 6-6 6',
  filter:'M3 6h18 M6 12h12 M9 18h6',
  layers:'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
  book:'M3 4c4-1 7 0 9 2 2-2 5-3 9-2v14c-4-1-7 0-9 2-2-2-5-3-9-2z M12 6v14'
};
export const icon=(name,size=20)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';
const key='yu-study:appearance';
export function appearance(){
  try{
    const saved=localStorage.getItem(key);
    return ['light','dark','system'].includes(saved)?saved:'dark';
  }catch{return 'dark'}
}
export function appearancePicker(){
  const current=appearance();
  const modes=[['light','라이트'],['dark','다크'],['system','시스템']];
  return '<fieldset id="appearance" class="appearance-setting"><legend class="sr-only">화면 모드</legend>'+
    modes.map(([mode,label])=>'<label><input type="radio" name="appearance" value="'+mode+'"'+
      (current===mode?' checked':'')+'><span class="appearance-sample" aria-hidden="true"></span><span>'+label+'</span></label>').join('')+
    '</fieldset>';
}
export function useAppearance(mode,persist=true){
  if(!['light','dark','system'].includes(mode))mode='system';
  if(persist)try{localStorage.setItem(key,mode)}catch{}
  document.documentElement.dataset.appearance=mode;
  const dark=mode==='dark'||mode==='system'&&matchMedia('(prefers-color-scheme:dark)').matches;
  document.querySelector('meta[name="theme-color"]').content=dark?'#090909':'#f5f5f5';
}
export function startAppearance(){
  useAppearance(appearance(),false);
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>useAppearance(appearance(),false));
}
