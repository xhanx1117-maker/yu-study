import {fixturePaper} from './bulk-fixture.mjs';

// The search and filter controls live in the populated library and notebook.
export async function seedLibrary(page,base){
  await page.goto(base+'proof.html');
  await page.evaluate(async bytes=>{
    const {change,hash}=await import('/proof-src/db.js'),{record}=await import('/proof-src/model.js');
    const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),key=await hash(pdf);
    await change(s=>{
      const doc={id:'example',subject:'행정법',title:'2026_국가직9급_정규_행정법_가형_문제지',
        type:'문제지',year:'2026',exam:'국가직 9급',form:'가',count:25,hash:key,countKnown:true,scanned:true,session:'demo'};
      s.documents.push(doc);s.sessions.push({id:'demo',doc:doc.id,date:new Date().toISOString()});
      record(s,doc,'demo',[1]);
    },[[key,pdf]]);
  },[...await fixturePaper(25)]);
  await page.goto(base);
  await page.locator('#app:not([inert]) #home-weak').waitFor();
}
