import test from 'node:test';
import assert from 'node:assert/strict';
import {topicResolver,guidePage} from '../src/guide-catalog.js';
import {paperGuideIds} from '../src/guide-pins.js';
import {remediesEdition,restoreRemedies} from '../src/official-law-remedies.js';
import {currentAnswerSummary} from '../src/official-corrections.js';

const book={id:'PRB-2FF98063917A6C5F',subject:'행정학',year:'2026',exam:'국가직 9급',form:'가',count:20,available:20,
 contentHash:'9cc52140fafc17c3669b1b6ff40463e2aad5bcb78c2743df06f383f0bd5f31bf',
 pdfHash:'78489c5cb414d4cf4dbaa6645e52de1a39692ebb27f34fbe2ffd17ce6373e039'};
const doc={id:'doc',subject:book.subject,hash:book.pdfHash,officialPaperId:book.id,count:20};
const catalog=[71,74,154,155].map(n=>({id:'PA-'+String(n).padStart(3,'0'),subject:'행정학',number:String(n),enabled:true}));
const index={paperFor:()=>book};
const local=(attrs={})=>({id:'doc#10',number:10,doc:'doc',...attrs});
const old={id:book.id+'-Q10',subject:book.subject,theme:'PA-074',secondary:[],group:'',concept:'',difficulty:'',parents:[]};
const ids=(s={},d=doc,source=index)=>topicResolver(s,source,catalog)(d,10).map(t=>t.id);
test('official topics follow the exact booklet without rewriting a grade, a question or a tag',()=>{
 const a={questions:[local()],bankTags:[old]},copy=structuredClone(a);
 assert.deepEqual(ids(a),['PA-071']);
 assert.deepEqual(ids(),['PA-071']);
 assert.deepEqual(a,copy);
 const last=topicResolver({},index,catalog)(doc,20);
 assert.deepEqual(last.map(t=>t.id),['PA-155','PA-154']);
 assert.deepEqual(last.map(t=>guidePage(t).start),[52,52]);
});
test('unknown editions, stale references and inconsistent metadata cannot trigger the fallback',()=>{
 for(const k of ['id','contentHash','pdfHash','subject','year','form','exam','count','available']){
  const bad={...book,[k]:'x'};
  assert.deepEqual(paperGuideIds(bad,10),[]);
 }
 for(const n of [null,0,21,5.1,'10',NaN])assert.deepEqual(paperGuideIds(book,n),[]);
 for(const d of [{deleted:true},{subject:'행정법'},{hash:'bad'},{hash:''},{count:25},{officialPaperId:'bad'}])assert.deepEqual(ids({},{...doc,...d}),[]);
 assert.deepEqual(ids({},doc,{}),[]);
 assert.deepEqual(topicResolver({},index,catalog)(doc,10,null,'other'),[]);
});
test('manual primary, secondary, removal, review flags and a prior save all win over suggestions',()=>{
 const resolve=(q,tag=old)=>ids({questions:q?[local(q)]:[],bankTags:[tag]});
 assert.deepEqual(resolve({theme:'PA-154',secondary:['PA-155']}),['PA-154','PA-155']);
 assert.deepEqual(resolve({classificationNeedsReview:true}),[]);
 assert.deepEqual(resolve({theme:'PA-074',editVersions:{theme:'own'}}),['PA-074']);
 assert.deepEqual(resolve({theme:'',editVersions:{theme:'removed'}}),[]);
 assert.deepEqual(resolve({theme:null,editVersions:{secondary:'emptied'}}),[]);
 assert.deepEqual(resolve(null,{...old,theme:''}),[]);
 assert.deepEqual(resolve(null,{...old,parents:['p']}),['PA-074']);
 assert.deepEqual(resolve(null,{...old,group:'g'}),['PA-074']);
 assert.deepEqual(resolve(null,{...old,concept:'my concept'}),['PA-074']);
 assert.deepEqual(resolve(null,{...old,secondary:['PA-155']}),['PA-074','PA-155']);
 assert.deepEqual(resolve({subject:'행정법',theme:'PA-071'}),[]);
});

test('an unrelated catalog page stays hidden on a reviewed gap unless the student chose it',()=>{
 const p={...book,id:'PRB-9A4FB5E3442829D9',year:'2021',exam:'지방직 7급',form:'B',
  contentHash:'d9ebffd068dc8df7bb3e3d9b71c38222d58a46cd8669a8fcd2530f37c34e97e0',
  pdfHash:'385f60761cbb87a5730b7f5d3d3e93bf7d0614ce470b502cdbfd4cf618394db4'};
 const d={...doc,hash:p.pdfHash,officialPaperId:p.id},t={...old,id:p.id+'-Q14'};
 const get=(tag,copy=p)=>topicResolver({bankTags:[tag]},{paperFor:()=>copy},catalog)(d,14).map(t=>t.id);
 assert.deepEqual(get(t),[]);
 assert.deepEqual(get({...t,group:'chosen'}),['PA-074']);
 assert.deepEqual(get(t,{...p,form:'D'}),['PA-074']);
});
test('a paper without a PDF can use page positions only for the original bank record',()=>{
 const p={...book,id:'PRB-9ED15D3FE1B50F3A',year:'2024',subject:'행정법',exam:'제1회 지방직공무원 시험(시도교육청)',form:'C',
  contentHash:'21b12640bbcc54124b9964d0143b978011224d689d522190586638f80cb185b2',pdfHash:''};
 const d={...p,hash:'',bankOnly:true,officialPaperId:p.id},t={subject:'행정법',number:'5',id:'AL-05'};
 const lookup=topicResolver({},{paperFor:()=>p},[t]);
 assert.deepEqual(lookup(d,1),[t]);
 for(const change of [{id:'other'},{bankOnly:false},{hash:'other'},{contentHash:'other'}])assert.deepEqual(lookup({...d,...change},1),[]);
});
const pdf={id:'PRB-0A77D762FE1D37A8',year:'2018',examId:'EXM-2018-08',subject:'행정법',subjectCode:'825',form:'가',count:20,available:20,
 contentHash:'fda194321404d08933f21317860026debcebf616c6a0933ef7e84c35f9aefc11',
 pdfHash:'87faea70ad7e561834f705c6669c4947309d43fa3b82e35c4ef0303ebf44979c',
 answerHash:'51e6198baa690454d06046f6f9cc08553a9749e9e87c74ed509c92a46364eb42'};
const text=['조건 ㉠과 ㉡','| | [[밑줄]] ㉠ [[/밑줄]] | [[밑줄]] ㉡ [[/밑줄]] |','|---|---|---|',
 '| ① | A | C |','| ② | A | D |','| ③ | B | C |','| ④ | B | D |'].join('\n');
const q={id:pdf.id+'-Q11',number:11,group:'58356',answer:'1',source:'정답표',status:'검토 필요',warnings:['FEW_CHOICES'],
 crosscheck:'비교불가(선택지 텍스트 없음)',parts:[text,'다음 중 맞는 것은?','','','','','','']};
test('the case table becomes four distinct pairs only for a confirmed edition',()=>{
 const rows=[q,{number:12}],before=structuredClone(rows),[first,next]=restoreRemedies(pdf,rows);
 assert.equal(first.status,'공개 정답');
 assert.deepEqual(first.parts,['조건 ㉠과 ㉡',q.parts[1],'','㉠ A · ㉡ C','㉠ A · ㉡ D','㉠ B · ㉡ C','㉠ B · ㉡ D','']);
 assert.equal(first.answer,q.answer);assert.equal(next,rows[1]);assert.deepEqual(rows,before);
 assert.equal(currentAnswerSummary({hash:pdf.contentHash,final:19}),false);
 assert.equal(currentAnswerSummary({hash:pdf.contentHash,final:20}),true);
 for(const k of ['id','year','examId','subject','subjectCode','form','count','available','pdfHash','contentHash','answerHash']){
  const unknown={...pdf,[k]:null};
  assert.equal(remediesEdition(unknown),false);assert.equal(restoreRemedies(unknown,rows),rows);
 }
 for(const bad of [{answer:'2'},{answerConflict:true},{source:'메모'},{warnings:['FEW_CHOICES','TEXT']},
  {parts:[text.replace('④','③'),...q.parts.slice(1)]},{parts:[text.replace('D |\n| ③','C |\n| ③'),...q.parts.slice(1)]}]){
  const list=[{...q,...bad}];assert.equal(restoreRemedies(pdf,list),list);
 }
});
