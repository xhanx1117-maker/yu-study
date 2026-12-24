import {checksum} from './recall-review.js';

// Reviewed exceptions that cannot stand alone outside the full question.
// Compare both text and stem before offering a card in any entry point.
// Exam answers, original options and existing review history remain intact.
const sourceOnly=new Set([
  '7176c251f7d5dc5c', // Separation of costs and benefits vs. an externality
  'e6b644f0fe27cf92', // Former electronic hearing procedure
  '0b5840d8ebe4b1e3', // Reserved legislation vs. its technical details
  '34c0d3a7ae4945e4'  // Voluntariness vs. proportionality in guidance
]);
const part=text=>checksum((text||'').normalize('NFC').replace(/\s+/gu,''));

// A checked exam key can still describe an older rule. Keep those questions in
// the archive, but don't rehearse their options as timeless facts.
const period=/(?:당시|구\s*시행령|출제\s*후|당초|옛\s*조문|구\s+[가-힣]+법|출제\s*내용|시행\s*전|구\s*법령|과거|종전|개정\s*전)|(?:19|20)\d{2}년(?:에는|.{0,18}(?:규정이었다|시험은))/u;
const contrast=/(?:현행|현재|지금|오늘날|이제|기준일의|이후|신설|개정|폐지|옮기|옮길|당시(?:에는|의?\s*(?:설명|문구|법제|규정|법령|판정|기준|기관)))|명칭까지|기관\s*명칭/u;
const change=/(?:신설|개정\s*(?:행정|이후|되|된|후)|법령\s*개정|폐지된|바뀐|명문화|시행\s*전|새로\s*도입|법제화|입법화|더는|현재는|현행.{0,15}소급하면|예전\s*규정|시험\s*이후|출제\s*사례의\s*구\s|당시.{0,20}(?:기준으로|문언)|시점의\s*기준|시점에\s*따라|출제\s*(?:후|무렵|당시)|이후.{0,22}달라|판례\s*변경|그대로.{0,12}(?:옮기|적용하|외우|암기))/u;
const formerOffice=/(?:기획재정부|기재부|행정자치부|안전행정부|방송통신위원회|여성가족부|국가보훈처|산업통상자원부|미래창조과학부)/u;

export function recallEligible(item,note){
  if(!item.statement?.trim()||!item.reason?.trim()||!item.heading?.trim()&&!item.context?.trim())return false;
  if(!item.context&&sourceOnly.has(part(item.heading)+part(item.statement)))return false;
  const text=[item.heading,item.context,item.statement,item.reason].join(' ');
  if(item.subject==='행정학'&&/국가정보화\s*기본법|(?:19|20)\d{2}년\s*현재/u.test(text))return false;
  if(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F\uE000-\uF8FF]|□|표시된\s*부분|<\/?\w+>|(?:해설|정답)\s*(?:보류|없음|오류)|(?:법령|정답|판례)\s*변동/u.test(text))return false;
  if(!item.context&&/(?:위|이|해당)\s*(?:글|상황|그림|사안|표에|대화|사례)|(?:\(가\)|\(나\)|㉮|㉯)/u.test(item.statement))return false;
  if(/※|고르시오|[?？]|해당\s*문항|[①-⑳]|[ㄱ-ㅎ]/u.test(item.statement))return false;
  const current=(note?.law?.current||'').replace(/\s+/gu,' ');
  if(change.test(current)||period.test(current)&&contrast.test(current))return false;
  if(/시험일에|(?:출제|시험)\s*당시|이\s*시험(?:은|의|에서)|(?:신설|개정|도입|시행)된\s*조문|(?:19|20)\d{2}년(?:에는|의\s*.+위원회|부터\s*.+통합|에만)/u.test(item.reason))return false;
  return item.subject!=='행정학'||!formerOffice.test(text)||/역대\s*정부|정부의\s*조직개편/u.test(item.heading);
}
