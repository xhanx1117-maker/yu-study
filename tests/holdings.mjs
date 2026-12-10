import test from 'node:test';
import assert from 'node:assert/strict';
import {holdings,holdingsRange} from '../src/holdings.js';

test('holdings intersects stored ranges with 2015–2026 and resets an empty intersection',()=>{
  const full={from:2015,to:2026};
  for(const old of [undefined,{from:2010,to:2014},{from:2027,to:2029},{from:2023,to:2022},{from:'unknown',to:2023}])assert.deepEqual(holdingsRange(old),full);
  assert.deepEqual(holdingsRange({from:2007,to:2017}),{from:2015,to:2017});
  assert.deepEqual(holdingsRange({from:'2024',to:'2030'}),{from:2024,to:2026});
  assert.deepEqual(holdingsRange({from:2015,to:2015}),{from:2015,to:2015});
});

test('holdings and missing rows use the administered year and preserve originals and out-of-range marks',()=>{
  const subject='행정법',exam='국가직 9급',mark=y=>JSON.stringify([subject,String(y),exam]);
  const paper=(id,year,fields={})=>({id,subject,year,exam,type:'기출문제지',title:id,...fields});
  const archive={documents:[
    paper('first','2015'),paper('dated','2027',{examDate:'2026-12-05',recruitmentYear:'2027'}),
    paper('labeled','2025',{heldYear:'2024',recruitmentYear:'2025'}),
    paper('old reprint','2023',{originalYear:'2012'}),paper('trash','2025',{deleted:true}),
    paper('cohort only','2023',{recruitmentYear:'2023'}),
    paper('contradiction','2023',{heldYear:'2023',date:'2022-04-02'}),
    paper('connected','',{officialPaperId:'pub'})],
    sessions:[],questions:[],events:[],reviews:[],inventoryMarks:{[mark(2014)]:'미등록',[mark(2017)]:'미등록',[mark(2025)]:'미시행·미출제'},
    paperFor:d=>d.officialPaperId==='pub'?{year:'2020'}:undefined};
  const saved=JSON.stringify(archive),rows=holdings(archive,{subject,from:1999,to:2042,exams:[exam]});
  assert.deepEqual(rows.map(r=>r.year),Array.from({length:12},(_,i)=>2026-i));
  assert.deepEqual(rows.flatMap(r=>r.docs.map(d=>[r.year,d.id])),[[2026,'dated'],[2024,'labeled'],[2020,'connected'],[2015,'first']]);
  assert.deepEqual(rows.filter(r=>r.status==='미등록').map(r=>r.year),[2017]);
  assert.equal(rows[1].status,'미시행·미출제');
  assert.equal(JSON.stringify(archive),saved);
});
