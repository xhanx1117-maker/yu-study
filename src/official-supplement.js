// 인사혁신처 2017 생활안전분야 추가선발 최종정답표 2쪽의 9급 과목별 행.
// The source ZIP catalogs this joint 7급/9급 PDF under the 7급 sitting.
const keyHash='1129b9eaa85ceef9fafb72b2a97b730a503bf781e5493b42c7005d9dfb1fa295';
const booklets=new Map([
  ['cb29da4093966546f67f399d6c99676ef370195cb3626060af68f47dc8bc72b4',
    {id:'PRB-0D356211488AFA8D',form:'마',subject:'국어',row:18,pdfHash:'6112a6d9ed34d9f17010f7c4866511e8c7b064c3b802dfeb61480b9e9251d638',final:'13422123412413243124'}],
  ['35da23e81bbdb0e0b4183663a37d35f472083910b2517f942ff6b7227046968c',
    {id:'PRB-57449A55CC1990AB',form:'마',subject:'영어',row:22,pdfHash:'f6e92a42e3b6b05c0db9ad5d84a0da76c5ec18505fd6e8d5bb083263c4a5ee9b',final:'12313223411232244441'}],
  ['fdb10e2c5980d4028b1ff24d34e99ad7740d5520d3d679c5c63a9f98e21691e4',
    {id:'PRB-87DD9BDFA9347861',form:'나',subject:'행정학',row:27,pdfHash:'eedee1623b14aaa83fe56998e875608a4c1376de500b2614c4773641887ac384',final:'13213241344424234223'}],
  ['ded39fb99c04f5f8cb6d5683eaf351d20486dad3e78ad2ec30f5e4ddab8df6b1',
    {id:'PRB-97F6C32C2993E3B5',form:'나',subject:'국어',row:18,pdfHash:'afd0666bd3ac98e189258082fc5418115e82fdd75b4c4f7b8d18252783acd089',final:'43432133413412242124'}],
  ['f12edb934bca32b11625a40c230713edd8bad1104e1d109a50dfda84c36ed37d',
    {id:'PRB-B400BF62DC10CCFC',form:'나',subject:'영어',row:22,pdfHash:'ee518cdafeb17855181bbd5a47a9cd679cd80256ba9d2e7e6612b3a6dc89092d',final:'42343233414233241441'}],
  ['2e523f92acf5fc6b5f90dde13696322951b202eded382604096e4745f02b6b24',
    {id:'PRB-DDA767D5F9EE0A33',form:'마',subject:'행정학',row:27,pdfHash:'32a1c4e73426ce7a09eaac03493271e62c37c9f0474cd9d77f55bd2ec870b2df',final:'43243211341421231223'}],
  ['9cd23251fea862c5b2990e13468c1654618be1e9fd5c026ddfe161b616a262d8',
    {id:'PRB-2959478450107FE6',form:'나',subject:'행정법',row:26,pdfHash:'07352b6701e4d25e91cb0e8a6b54410eb456f69e20a377279cf6afe855e3be36',final:'23444114321223442312'}],
  ['013ab7ff5211575bb7f9f3263b23d5729e8c45b34734856a911a61914e2ca5f4',
    {id:'PRB-DA5F645C30320A83',form:'마',subject:'행정법',row:26,pdfHash:'d266890e20d468e78511354f7ded4e6ce45fc95bce7bfa39bf8901ad55a36c71',final:'33414144324222443312'}]
]);
export function supplementaryKeyHash(paper){
  const edition=booklets.get(paper?.contentHash);
  if(edition&&paper.id===edition.id&&paper.pdfHash===edition.pdfHash&&paper.form===edition.form&&
      paper.examId==='EXM-2017-98'&&paper.year==='2017'&&paper.subject===edition.subject&&paper.count===20&&
      (!paper.answerHash||paper.answerHash===keyHash))return keyHash;
}
export function publishedSupplementRows(paper,rows){
  if(!supplementaryKeyHash(paper))return rows;
  const {final,row}=booklets.get(paper.contentHash);
  return rows.map(q=>{
    if(q.id!==paper.id+'-Q'+q.number||q.answer!==final[q.number-1]||!['가답안','검토 필요'].includes(q.status)||q.source!=='정답가안'||
        q.crosscheck?.includes('불일치')||q.answerConflict||!q.warnings.includes('PROVISIONAL_ANSWER'))return q;
    const warnings=q.warnings.filter(value=>value!=='PROVISIONAL_ANSWER');
    return {...q,status:q.status==='검토 필요'||warnings.length?'검토 필요':'공개 정답',
      source:'인사혁신처 2017 생활안전분야 추가선발 최종정답표 2쪽 연번 '+row+' · 9급 '+(paper.subjectName||paper.subject)+' '+paper.form+'책형',
      crosscheck:[q.crosscheck,'실물 최종정답표와 기존 정답가안 일치'].filter(Boolean).join(' · '),warnings};
  });
}
export function staleSupplementSummary(summary){
  const edition=booklets.get(summary.hash);
  if(!edition)return false;
  const review=edition.subject==='영어'?6:edition.subject==='국어'?1:0;
  return summary.final!==20-review||summary.review!==review;
}
