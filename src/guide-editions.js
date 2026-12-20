// Startup reads only edition metadata when checking backups. Keep the full
// table of per-question page links in the on-demand reading modules.
export const guideBooks={
  국어:{size:24,title:'실전 풀이법',hash:'0979c887fadd4f75a57cdf2c732a41c8bbe47bad0c176ba3fc4c16668602c8df'},
  영어:{size:24,title:'실전 풀이법',hash:'ea2648780719f22a25f70dca5c0b976c3593875052f39f30c213d02253bdf06f'},
  행정법:{size:74,title:'필기노트',hash:'3183a31004631081c5ee5cec7bb61115fbda8217d21a524ea7849d5032e81d54',
    starts:[3,3,4,4,5,6,7,7,8,8,9,9,10,11,12,13,14,14,15,16,17,17,18,19,19,20,20,21,22,23,24,25,26,26,27,28,28,30,30,31,31,32,33,34,35,35,36,37,38,39,39,40,42,45,46,47,48,49,49,50,50,51,52,52,54,55,56,57,59,59,60,62,63,64,65,68,70,70,71,72,74],ends:{"27":21,"34":27,"37":29,"52":41,"53":44,"64":53,"66":56,"68":58,"71":61,"75":67,"76":69,"80":74}},
  행정학:{size:68,title:'필기노트',hash:'2d02c6251953b0b8e2d9143ea4713890eba72758aff8309d13ae33dcbd3ffd16',
    starts:[5,5,5,5,6,6,7,7,7,7,8,8,8,9,9,10,10,10,10,11,11,11,12,12,12,12,12,13,13,13,13,13,14,14,14,14,14,15,15,15,15,16,16,16,16,17,17,17,17,17,18,18,18,18,18,19,19,19,19,20,20,20,20,21,21,21,22,22,22,23,23,23,24,24,24,24,25,25,25,25,26,26,26,27,27,27,28,28,28,29,29,30,30,31,31,31,31,31,32,32,32,32,33,33,34,34,34,34,35,35,36,36,36,37,37,38,38,39,39,39,39,40,41,42,42,43,43,43,44,44,44,45,45,45,45,46,46,46,47,47,47,48,48,49,49,50,50,50,51,51,51,51,51,52,52,52,53,53,54,55,55,56,56,57,57,58,58,59,60,60,61]}
};
export const combinedHash='ea39e1c90bf400522b23f5b7288c331cfbae6895e824ef0c71dce4f07e17c3ed';
// The numbered A4 law volume adds only a footer. Topic anchors are unchanged.
export const numberedLawHash='b4ebac9a86c1620e8b992fe562d2998ab40b00fec4e3c0c80121f93f867ef87c';
export const guideSubjects=Object.keys(guideBooks);
// Revision PDFs keep the original page numbers. Backups may still refer to the first edition.
export const revisedGuideHash=Object.freeze({
  국어:'e99a61ab839bdc2c6aa32b10af367829204d056f3299fa700ce9d78a3803e74f',
  영어:'c6dbb7c25551eeec22f91afe1b0fa90ffa517da41ceb3591c838b83541a63dce',
  행정법:'d08bc1db6d41a2019decd05ea1662dd5333e3f8e4922bb89991b4df2017c312d',
  행정학:'e0ab76e20c24aede26c229ab88c1ecc4cf28071cfbb93742f9037051fce9bf24',
});
export function editionSubjects(hash){
  if(hash===numberedLawHash)return ['행정법'];
  return hash===combinedHash?['국어','영어']:guideSubjects.filter(s=>guideBooks[s].hash===hash||!!hash&&revisedGuideHash[s]===hash);
}
