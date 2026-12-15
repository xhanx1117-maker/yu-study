import {comparable} from './recommendation-focus.js';

const broadTopics=new Set('행정법 행정학 행정법총론 정책학 조직론 정책론 인사행정 재무행정 지방행정 예산 정책 행정 행정행위 행정소송 정책과정 행정조직 행정입법 행정계획 행정절차 행정법의일반원칙 행정의실효성확보수단 행정이론 조직이론 예산제도'.split(' '));

// Accept an issue stated as the explicit subject of a question. Qualifiers
// such as the parties or a limitation period can change the issue. Avoid
// collapsing those prompts to the same broad noun.
function namedHeading(stem){
  const label=stem.trim().match(/^([가-힣A-Za-z·ㆍ\s]{3,36}?)에\s*(?:대한|관한)\s*(?:설명|다음|것|내용|판례|헌법재판소|대법원|이론|견해|논의)/u)?.[1]?.trim();
  if(!label||!/[가-힣]$/u.test(label)||comparable(label).length>22||broadTopics.has(comparable(label)))return '';
  if(/^(?:다음|아래|위의|보기)|사례|경우|사안|설명|내용|제시문|각각|해당|이러한|옳은|중에서|\s(?:그|이|한|및|또는|각|한편|다른|어느|있는|없는|대한|관한)$/u.test(label))return '';
  return label.replace(/\s+/gu,' ');
}
export function promptConcepts(subject,stem,issues){
  if(!['행정법','행정학'].includes(subject))return [];
  const heading=namedHeading(stem);
  if(!heading)return issues;
  if(issues.length===1){
    const core=comparable(issues[0]),full=comparable(heading);
    if(full===core||[core+'제도',core+'의원칙',core+'이론',core+'론',core+'법'].includes(full))return issues;
  }
  return [heading];
}

export const isBroadTopic=label=>broadTopics.has(comparable(label));

// Literal issues named in the prompt. These are hints, never textbook IDs.
// An answer choice mentioning a familiar term is not enough evidence.
const topics={
  행정법:[
    '하자의 승계','하자의 치유','사정판결','제소기간','원고적격','협의의 소의 이익','기속력','기판력','공정력','불가쟁력','불가변력',
    '부당결부금지','신뢰보호','처분성','처분사유의 추가','처분사유의 변경','행정대집행','이행강제금','즉시강제','결과제거청구권',
    '공법상 당사자소송','부작위위법확인소송','행정행위의 부관','행정행위의 하자','행정행위의 효력','행정행위의 취소',
    '행정행위의 철회','행정행위의 무효','기속행위','재량행위','재량권','행정입법','행정계획','법규명령','행정규칙',
    '행정지도','공법상 계약','사인의 공법행위','개인적 공권','자기구속','비례원칙','평등원칙','행정절차','절차상 하자',
    '사전통지','의견제출','이유제시','행정조사','정보공개','개인정보 보호','인허가 의제','제재처분','과징금','과태료','행정벌',
    '행정상 강제집행','행정상 강제징수','국가배상','행정상 손해배상','손실보상','토지수용','수용재결','행정심판','취소소송','무효등확인소송',
    '집행정지','가처분','피고적격','대상적격','소의 변경','위법성 판단','행정소송의 한계','선결문제','통치행위','공법관계',
    '공물의 사용','행정기본법','행정상 법률관계','법률유보','단계적 행정결정','행정상 확약','행정청의 확약'
  ],
  행정학:[
    '엽관주의','실적주의','대표관료제','무의사결정','주인－대리인','역선택','도덕적 해이','점증주의','총체주의','정책의 창',
    '쓰레기통 모형','단절균형','경로의존','거래비용','기술의 표준화','예비타당성조사','실시간 예산','영기준예산','총액배분',
    '소방안전교부세','특별교부세','지방교부세','배분적 효율성','파킨슨','피터의 법칙','정부실패','시장실패','공공선택',
    '신공공관리','신공공서비스','신제도주의','거버넌스','행정가치','행정이념','공공재','정부규제','규제정책','행정책임','행정통제',
    '정책의제','정책네트워크','정책참여자','정책결정모형','정책결정 이론','정책집행','정책평가','정책유형','정책분석',
    '정책변동','합리모형','혼합주사','델파이','비용편익','비용효과','내적 타당성','외적 타당성','균형성과표','관료제의 병리',
    '조직문화','매트릭스 조직','네트워크 조직','조직구조','동기이론','동기부여','동기 유발','리더십','목표관리','직무평가',
    '직무분석','직위분류제','계급제','직업공무원제','근무성적평정','고위공무원단','개방형 직위','공무원연금','공무원의 징계',
    '공직자윤리','공무원노동조합','성과주의 예산','품목별 예산','계획예산','주민참여예산','국가재정법','예산과정','예산편성',
    '예산집행','예산의 원칙','발생주의','복식부기','재정준칙','특별회계','추가경정예산','재정자립도','재정자주도','국고보조금',
    '지방재정','자치경찰','주민참여','주민감사청구','주민투표','주민소송','주민소환','지방의회','지방분권','지방자치법','지방세',
    '전자정부','공공데이터','정보공개','행정서비스헌장','조직시민행동','지방공기업','직무특성이론','특별지방행정기관','지방자치단체의 기관구성'
  ]
};

const vocabularies=new Map(Object.entries(topics).map(([subject,list])=>[subject,
  list.map(name=>[name,comparable(name)]).sort((a,b)=>b[1].length-a[1].length)]));
export function namedIssues(subject,text){
  const labels=[];
  let rest=text;
  for(const [label,key] of vocabularies.get(subject)||[]){
    if(!rest.includes(key))continue;
    labels.push(label);
    // A single 주민참여예산 occurrence is not a two-topic comparison.
    rest=rest.replaceAll(key,' ');
  }
  return labels;
}
