import {icon} from './interface.js';
import {esc} from './ui.js';
import {studyDay} from './study-events.js';

export const metric=(value,label)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
export function recentHomeWrong(s,documents){
  const docs=new Map(documents.map(d=>[d.id,d])),latest=new Map(),recentWrong=[];
  for(const event of s.events){
    if(!latest.has(event.q)||event.date>latest.get(event.q))latest.set(event.q,event.date||'');
  }
  for(const question of s.questions){
    const doc=docs.get(question.doc);
    if(!doc||!latest.has(question.id))continue;
    const at=latest.get(question.id);
    if(recentWrong.length===3&&at<=recentWrong[2].at)continue;
    const before=recentWrong.findIndex(row=>row.at<at);
    recentWrong.splice(before<0?recentWrong.length:before,0,{doc,question,at});
    if(recentWrong.length>3)recentWrong.pop();
  }
  return recentWrong;
}
export function homeMetrics(log,today=studyDay(new Date())){
  let wrong=0,solved=0;
  for(const row of log)if(row.day===today){
    if(row.kind==='wrong')wrong++;
    if(row.kind==='solved')solved++;
  }
  return metric(wrong,'오답')+metric(solved,'풀이 완료');
}
export function homeOverview(log,subjects){
  const day=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'}).format(new Date());
  return '<section class="home-overview"><div class="overview-caption"><span>'+icon('calendar',16)+'<span data-home-date>'+esc(day)+'</span></span><button id="home-target" class="exam-banner" aria-label="목표시험 날짜 설정"></button></div><div class="overview-content">'+
    '<button id="home-history">오늘의 학습'+icon('chevron',15)+'</button><dl class="metrics today-metrics">'+
    homeMetrics(log)+'</dl></div><div id="home-daily"></div></section>'+
    '<div class="home-lookup"><form id="home-search" class="home-search" role="search">'+icon('search')+
    '<input type="search" id="home-query" aria-label="기출문제 검색" enterkeyhint="search" placeholder="시험명, 과목, 시험지 번호"><button type="submit">검색</button></form>'+
    '<section class="home-shelf"><h2 class="sr-only">과목별 서재</h2><div class="subject-shelf">'+
    subjects.map((sub,i)=>'<button data-sub="'+i+'">'+esc(sub)+'</button>').join('')+'</div></section></div>';
}
export function homeActions(){
  return '<div class="home-actions">'+[['bank','library','문제은행'],['topics','notebook','테마별 기출'],['weak','weak','AI 약점 진단'],['next','layers','다음 시험지 추천'],['mock','mock','실전 동형 모의고사']].map(([id,symbol,label])=>'<button id="home-'+id+'">'+icon(symbol)+'<span>'+label+'</span></button>').join('')+'</div>';
}

export const historyView={subject:'',period:'7일',custom:[],limit:30,trend:false,
  themeSort:'rate',themeLevel:'theme',themeMore:'',themeOpen:null,sourceLimit:5};
export const historySnapshot=()=>({...historyView,custom:[...historyView.custom]});
export function restoreHistory(saved){if(saved)Object.assign(historyView,saved)}
