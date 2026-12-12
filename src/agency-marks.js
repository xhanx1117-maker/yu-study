import {esc} from './ui.js';

const marks=new Map([
  ['PSAT',{file:'psat.svg',name:'PSAT 방패',original:true}],
  ['국회',{file:'assembly.svg',name:'국회직 의사당',original:true}],
  ['국가직',{file:'mpm.svg',name:'대한민국 정부상징',source:'https://www.mpm.go.kr/mpm/about/abotMpm/aboutMi/',asset:'https://commons.wikimedia.org/wiki/File:Emblem_of_the_Government_of_the_Republic_of_Korea.svg'}],
  ['소방',{file:'fire.png',name:'119 소방',source:'https://commons.wikimedia.org/wiki/File:119logo_of_South_Korea.png',credit:'Cramk777',license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'}],
  ['군무원',{file:'mnd.svg',name:'국방부',source:'https://mnd.go.kr/mnd/322/subview.do',asset:'https://commons.wikimedia.org/wiki/File:Emblem_of_the_Ministry_of_National_Defense_(South_Korea).svg',license:'공공누리 제4유형',licenseUrl:'https://www.kogl.or.kr/info/licenseType4.do'}],
  ['경찰',{file:'police.svg',name:'경찰청',source:'https://www.police.go.kr/www/agency/intro/intro02.jsp',asset:'https://commons.wikimedia.org/wiki/File:Emblem_of_the_Korean_National_Police_Agency.svg'}]
]);

export function brandedAgencyMark(category){
  // The shared artwork is a display choice, not a change to the exam category.
  const mark=marks.get(category==='지방직'?'국가직':category==='국회직'?'국회':category);
  if(!mark)return '';
  const label=category+' 시험 구분 마크: '+mark.name;
  const url=(import.meta.env?.BASE_URL||'/yu-study/')+'agency/'+mark.file;
  return '<span class="card-agency card-agency--brand'+(mark.original?' card-agency--custom':'')+'" title="'+esc(label)+'"><img src="'+esc(url)+'" width="26" height="26" alt="'+esc(label)+'" decoding="async" draggable="false"></span>';
}

export function agencyMarkCredits(){
  const link=(url,label)=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>';
  return '<details class="box" data-settings-panel="agency-marks"><summary>시험 구분 마크 출처</summary>'+
    '<ul>'+[...marks].map(([category,mark])=>'<li>'+esc(category==='국가직'?'국가직·지방직':category)+' · '+(mark.original?esc(mark.name)+' · Yu: study 자체 제작':link(mark.source,mark.name))+(mark.credit?' / '+esc(mark.credit):'')+
      (mark.asset?' · '+link(mark.asset,'이미지 원본'):'')+(mark.license?' · '+link(mark.licenseUrl,mark.license):'')+'</li>').join('')+
    '</ul><p class="sub">시험 종류를 구분하는 데만 사용하며 기관의 공식 앱이 아닙니다.</p></details>';
}
