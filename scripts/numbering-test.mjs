// Exercise both crop printing and the complete two-subject layout with only
// synthetic originals. Test pixels on the exported pages, not just the plan.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
import {PDFDocument,PDFName,StandardFonts,rgb} from 'pdf-lib';
import {testServer} from './test-server.mjs';

async function fixture(id,subject,height){
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  const partial=await pdf.embedFont(StandardFonts.Helvetica);
  const width=595,H=842,size=12,perPage=height>120?5:8;
  const regions=[],starts=[];
  let page;
  for(let n=1;n<=10;n++){
    if((n-1)%perPage===0)page=pdf.addPage([width,H]);
    const top=22+(n-1)%perPage*(height+4),x=24,y=H-top-18;
    const ink=rgb(.48,0,0),prefix=n===8?'8.5 ':n+'. ',stem='Mark the correct statement.';
    const offset=font.widthOfTextAtSize(prefix,size);
    // Both separate prefix and merged prefix+stem occur in actual PDF text.
    // The decimal is the start of a sentence and must never be replaced.
    if(n===1){
      // A visible B shares the marker object, but has no Unicode value.
      // The next extractable text starts in an entirely different object.
      page.drawText(prefix+'B',{x,y,font:partial,size,color:ink});
      page.drawText('egin with this statement.',{x:x+font.widthOfTextAtSize(prefix+'B',size),y,font,size,color:ink});
    }else if(n===10){
      page.drawText(prefix.trim(),{x,y,font,size,color:ink});
      page.drawText(stem,{x:x+offset,y,font,size,color:ink});
    }else page.drawText(prefix+stem,{x,y,font,size,color:ink});
    page.drawText('A. '+subject.length+' items are on the list.',{x,y:y-19,font,size,color:rgb(0,0,.5)});
    for(let i=1;i<4;i++)page.drawText(String.fromCharCode(65+i)+'. Example option '+(i+1),{x,y:y-19-i*(height-45)/3,font,size});
    regions.push({page:pdf.getPageCount(),x:20/width,y:top/H,w:260/width,h:height/H});
    starts.push(4+offset);
  }
  await pdf.flush();
  const cmap=`/CIDInit /ProcSet findresource begin
12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <00> <FF> endcodespacerange
3 beginbfchar <31> <0031> <2E> <002E> <42> <0000> endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`;
  pdf.context.lookup(partial.ref).set(PDFName.of('ToUnicode'),pdf.context.register(pdf.context.flateStream(cmap)));
  return {id,subject,regions,starts,encoded:Buffer.from(await pdf.save()).toString('base64')};
}

const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const output=process.env.YU_PROOF_DIR&&path.join(process.env.YU_PROOF_DIR,'tmp','pdfs');
const server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
  const page=await browser.newPage({viewport:{width:1194,height:834},isMobile:true,hasTouch:true});
  await page.goto('http://127.0.0.1:'+server.address().port+'/yu-study/proof.html');
  const results=await page.evaluate(async({papers,save})=>{
    const {openPdf}=await import('/proof-src/pdf.js');
    const {prepareWorkbook,renderArea}=await import('/proof-src/workbook-source.js');
    const {writeWorkbook}=await import('/proof-src/export.js');
    const {hash}=await import('/proof-src/db.js');
    const files=new Map(),archive={documents:[]},rows=[];
    for(const {id,subject,encoded,regions,starts} of papers){
      const blob=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'application/pdf'});
      const doc={id,subject,hash:await hash(blob),title:subject+' 연습',count:10,exam:'국가직',year:'2026'};
      files.set(doc.hash,blob);archive.documents.push(doc);
      for(let number=10;number>=1;number--){
        const question={id:id+'#'+number,doc:id,number,regions:[regions[number-1]],reviewed:true};
        rows.push({id:question.id,question,doc,linked:[],count:1,start:starts[number-1]});
      }
    }
    const signal=new AbortController().signal,read=key=>files.get(key),noop=()=>{};
    const options={serial:true,number:false,source:false};
    const results=[];
    for(const [mode,filters] of [['search',{preserveSources:true}],['wrong',{}],['drill',{blindMock:true,preserveSources:true}],
      ['mock',{numbering:'admin-pair-v1',preserveSources:true,blindMock:true}]]){
      const mock=mode==='mock',items=mock?rows:[...rows.slice(0,3),rows[9]];
      const book=await prepareWorkbook(archive,items,{themeIds:[],...filters},options,signal,noop,read);
      const {file,separateNumbers}=await writeWorkbook(book,'연습 · '+mode,signal,noop,read);
      const pdf=await openPdf(file),pages=[],samples=[];
      try{
        for(let i=0;i<pdf.numPages;i++){
          const sheet=await pdf.getPage(i+1),view=sheet.getViewport({scale:1});
          const crops=book.plan.pages[i].placements.filter(p=>p.kind==='crop');
          const subjects=[...new Set(crops.map(c=>c.part.doc))];
          const text=(await sheet.getTextContent()).items.filter(t=>t.str?.trim());
          const bottom=text.filter(t=>t.transform[5]<30);
          pages.push({subjects,footers:bottom.map(t=>({text:t.str.trim(),offset:t.transform[4]+t.width/2-view.width/2}))});
          if(mock)continue;
          const scale=3,canvas=await renderArea(sheet,{x:0,y:0,w:1,h:1},scale,signal);
          const ctx=canvas.getContext('2d');
          for(const c of crops){
            const row=items.find(r=>r.id===c.item),z=c.scale*scale;
            const data=ctx.getImageData(Math.round(c.x*scale),Math.round(c.y*scale),Math.round(40*z),Math.round(40*z));
            let original=0,replacement=0,firstLetter=0,answer=0;
            for(let y=0;y<data.height;y++)for(let x=0;x<data.width;x++){
              const i=(y*data.width+x)*4,r=data.data[i],g=data.data[i+1],b=data.data[i+2];
              if(y<23*z&&x<(row.start-1)*z){
                if(r-g>50)original++;
                if(r<150&&Math.abs(r-g)<10)replacement++;
              }
              if(y<23*z&&x>row.start*z&&x<(row.start+7)*z&&r-g>50)firstLetter++;
              if(y>23*z&&x<13*z&&b-r>50)answer++;
            }
            const printed=text.find(t=>t.transform[4]>=c.x&&t.transform[4]<c.x+row.start*c.scale&&
              view.height-t.transform[5]>=c.y&&view.height-t.transform[5]<c.y+23*c.scale)?.str.trim();
            samples.push({number:row.question.number,printed,original,replacement,firstLetter,answer});
          }
          canvas.width=canvas.height=1;
        }
      }finally{await pdf.destroy()}
      const encoded=save?await new Promise(resolve=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(file);
      }):null;
      results.push({mode,pages,samples,encoded,separateNumbers,order:book.questionOrder.map(q=>q.doc+'#'+q.number)});
    }
    for(const [key,blob] of files)if(await hash(blob)!==key)throw Error('original changed');
    return results;
  },{papers:[await fixture('law','행정법',150),await fixture('admin','행정학',94)],save:Boolean(output)});
  if(output){
    await mkdir(output,{recursive:true});
    for(const r of results)await writeFile(path.join(output,'numbering-'+engine.name()+'-'+r.mode+'.pdf'),Buffer.from(r.encoded,'base64'));
  }
  for(const {mode,pages,samples,order,separateNumbers} of results){
    if(mode==='mock'){
      assert.equal(order.length,20);
      const ids=pages.map(p=>p.subjects.join(''));
      const law=ids.filter(v=>v==='law').length,admin=ids.filter(v=>v==='admin').length;
      assert.ok(law>admin&&admin>=1,'fixture exercises different subject lengths');
      assert.deepEqual(ids,[...Array(law).fill('law'),...Array(admin).fill('admin')]);
      for(const [i,{footers}] of pages.entries()){
        assert.equal(footers.length,1);
        assert.equal(footers[0].text.replace(/\s/g,''),i<law?(i+1)+'/'+law:(i-law+1)+'/'+admin);
        assert.ok(Math.abs(footers[0].offset)<1,'centered subject page number');
      }
    }else{
      assert.deepEqual(order,['law#10','law#9','law#8','law#1']);
      if(mode==='drill')assert.ok(separateNumbers.includes(3),'show the grading number when the source marker must stay');
      assert.equal(samples.length,4);
      for(const s of samples){
        const message=mode+' '+JSON.stringify(s);
        assert.ok(s.firstLetter>20,(s.number===1?'unmapped B':'first letter')+' must survive '+message);
        assert.ok(s.answer>20,'answer must survive '+message);
        if(s.number===8)assert.ok(s.original>30,'preserve leading decimal '+message);
        else if(s.number===1)assert.ok(s.original>30||s.printed?.startsWith('4.'),'preserve or renumber safely '+message);
        else{
          assert.ok(s.original<5&&s.replacement>10,'replace only the printed prefix '+message);
          assert.ok(s.printed?.startsWith((11-s.number)+'.'),'serial follows the output order '+message);
        }
      }
    }
  }
  console.log(engine.name()+': search and notebook renumbering, unmapped glyph, decimal fallback, original IDs and per-subject page numbers passed');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
