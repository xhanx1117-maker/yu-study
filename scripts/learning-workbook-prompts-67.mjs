// Synthetic PDF only. Serve the installed PDF and font assets on loopback,
// so this check needs neither a build nor a copy of a user's library.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright');
const {PDFDocument,PDFName,StandardFonts}=require('pdf-lib');

const grammar='밑줄 친 부분 중 어법상 옳지 않은 것을 고르시오.';
const blank='밑줄 친 부분에 들어갈 말로 가장 적절한 것을 고르시오.';
const src=process.env.YU_TEST_SOURCE||'src',mods=process.env.YU_DEPENDENCIES||'node_modules';
const assets={'pdf.min.mjs':'pdfjs-dist/legacy/build/pdf.min.mjs','pdf.worker.min.mjs':'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  'pdf-lib.min.js':'pdf-lib/dist/pdf-lib.min.js','pdfium.js':'@embedpdf/pdfium/dist/index.browser.js','pdfium.wasm':'@embedpdf/pdfium/dist/pdfium.wasm'};
const server=createServer(async({url},res)=>{
  if(url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Test</title>');return}
  let file;
  if(/^\/src\/[a-z0-9-]+\.js$/.test(url))file=path.join(src,path.basename(url));
  const vendor=url.slice('/vendor/'.length);
  if(url.startsWith('/vendor/')){
    if(Object.hasOwn(assets,vendor))file=path.join(mods,assets[vendor]);
    if(/^standard_fonts\/[\w.-]+\.(pfb|ttf)$/.test(vendor))file=path.join(mods,'pdfjs-dist',vendor);
    if(/^print-font\/(400\.css|files\/[\w-]+\.woff2?)$/.test(vendor))file=path.join(mods,'@fontsource/noto-sans-kr',vendor.slice(11));
  }
  const bytes=file&&await readFile(file).catch(()=>null);
  if(!bytes){res.writeHead(404).end();return}
  const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2'};
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(bytes);
});

// Map printable synthetic glyphs to Korean instructions and circled choices.
// Body numbers and the four choice positions go through actual PDF.js.
async function fixture(first=grammar){
  const pdf=await PDFDocument.create(),page=pdf.addPage([600,840]);
  const font=await pdf.embedFont(StandardFonts.Helvetica),special=await pdf.embedFont(StandardFonts.Courier);
  const chars=[...new Set('①②③④'+grammar+blank)],regions={};
  const encode=s=>[...s].map(c=>String.fromCharCode(65+chars.indexOf(c))).join('');
  for(const [n,x,top,lead] of [[1,25,60],[2,325,60],[13,25,190,first],[14,25,312],[19,325,190,blank],[20,325,312]]){
    if(lead){
      page.drawText('['+n+'~'+(n+1)+']',{font,size:10,x,y:840-top+19});
      page.drawText(encode(lead),{font:special,size:10,x:x+38,y:840-top+19});
    }
    page.drawText(n+'.',{font,size:10,x,y:840-top});
    page.drawText('Synthetic item '+n,{font,size:10,x:x+20,y:840-top});
    for(let i=0;i<4;i++){
      page.drawText(encode(chars[i]),{font:special,size:10,x:x+16,y:840-top-17*(i+1)});
      page.drawText('Choice '+(i+1),{font,size:10,x:x+32,y:840-top-17*(i+1)});
    }
    regions[n]={page:1,x:(x-4)/600,y:(top-12)/840,w:248/600,h:90/840};
  }
  await pdf.flush();
  const mapping=chars.map((c,i)=>'<'+(65+i).toString(16)+'> <'+c.charCodeAt(0).toString(16).padStart(4,'0')+'>').join('\n');
  const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin begincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'+
    '/CMapName /Adobe-Identity-UCS def /CMapType 2 def\n1 begincodespacerange <00> <FF> endcodespacerange\n'+
    chars.length+' beginbfchar\n'+mapping+'\nendbfchar\nendcmap CMapName currentdict /CMap defineresource pop end end';
  pdf.context.lookup(special.ref).set(PDFName.of('ToUnicode'),pdf.context.register(pdf.context.flateStream(cmap)));
  return {bytes:[...await pdf.save()],regions};
}

const data={...await fixture(),other:(await fixture(blank)).bytes};
const engines=[chromium,webkit].filter(e=>!process.env.YU_TEST_ENGINE||e.name()===process.env.YU_TEST_ENGINE);
assert.ok(engines.length,'Expected chromium or webkit');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
  for(const engine of engines){
    const browser=await engine.launch(engine===chromium?{executablePath:process.env.YU_BROWSER}:{});
    try{
      const page=await browser.newPage();
      await page.goto('http://127.0.0.1:'+server.address().port);
      const result=await page.evaluate(async({bytes,regions,other})=>{
        const {prepareWorkbook,renderArea}=await import('/src/workbook-source.js');
        const {writeWorkbook}=await import('/src/export.js'),{openPdf}=await import('/src/pdf.js');
        const {layoutForPrint}=await import('/src/workbook-pdf.js'),{hitTarget}=await import('/src/ink-targets.js');
        const {hash}=await import('/src/db.js');
        const pdfFile=data=>new Blob([new Uint8Array(data)],{type:'application/pdf'});
        const blob=pdfFile(bytes),edition=pdfFile(other),key=await hash(blob),otherKey=await hash(edition);
        const signal=new AbortController().signal,read=k=>k===key?blob:k===otherKey?edition:null,noop=()=>{};
        const docs=['영어','국어','행정법','행정학'].map(subject=>({id:subject,subject,count:20,hash:key,title:subject,
          detected:Object.fromEntries(Object.entries(regions).map(([n,r])=>[n,{regions:[r],reviewed:true}]))}));
        const otherDoc={...docs[0],id:'B',hash:otherKey};
        const archive={documents:[...docs,otherDoc],worksheets:[{id:'kept',refs:[{doc:'영어',number:13}],attempts:[{confirmed:true}]}]};
        const row=(n,d=docs[0])=>({id:d.id+'#'+n,question:{id:d.id+'#'+n,number:n,doc:d.id},doc:d,linked:[]});
        const make=(rows,flags={reconstructed:true,blindMock:true})=>prepareWorkbook(archive,rows,flags,{},signal,noop,read);
        const items=book=>book.plan.pages.flatMap(p=>p.placements);
        const labels=book=>items(book).filter(p=>p.kind==='label').map(p=>[p.item,p.text]);
        const rows=[1,2,14,19].map(n=>row(n)),before=JSON.stringify([archive,rows]);
        const book=await make(rows),{file,formats,separateNumbers}=await writeWorkbook(book,'Synthetic',signal,noop,read);
        const layout=await layoutForPrint(book,rows,signal,read),pdf=await openPdf(file);
        const printed=[],hits=[],numbers=[];
        try{
          for(const [i,sheet] of book.plan.pages.entries()){
            const page=await pdf.getPage(i+1);
            const content=await page.getTextContent();
            numbers.push(...content.items.map(t=>t.str?.trim()).filter(s=>/^\d+\.$/.test(s)));
            const canvas=await renderArea(page,{x:0,y:0,w:1,h:1},3,signal);
            const ctx=canvas.getContext('2d'),{width:w,height:h}=book.plan;
            function ink(x,y,width,height){
              const pixels=ctx.getImageData(3*x,3*y,3*width,3*height).data;
              return pixels.some((c,j)=>j%4===0&&c<120);
            }
            for(const p of sheet.placements.filter(p=>p.role==='instruction')){
              if(ink(p.x+20,p.y,p.width-24,13))printed.push(p.item);
            }
            const targets=layout.targets.filter(t=>t.page===i+1);
            for(const t of targets){
              const hit=hitTarget(targets,t.x,t.y,w*3,h*3);
              if(hit===t&&ink((t.x-t.w/2)*w,(t.y-t.h/2)*h,t.w*w,t.h*h))hits.push(t.n*10+t.choice);
            }
          }
        }finally{await pdf.destroy()}
        const both=await make([row(13),row(14),row(1),row(19),row(20)],{training:true});
        const subjects=await make(docs.map(d=>row(14,d)));
        const mixed=await make([row(14),row(13,otherDoc),row(13)]);
        let missing='';
        try{await make([{...row(14),requiresPassage:true}])}catch(e){missing=e.message}
        const shared={...regions[13],y:155/840,h:20/840,shared:true};
        const restored=await make([{...row(14),requiresPassage:true,bankPassages:[shared]}]);
        return {labels:labels(book),order:book.questionOrder.map(r=>r.number),printed,hits:hits.sort((a,b)=>a-b),
          formats,separateNumbers,numbers,mixed:labels(mixed),unchanged:before===JSON.stringify([archive,rows]),both:labels(both),subjects:labels(subjects),
          missing,repeated:labels(restored),shared:items(restored).filter(p=>p.part?.shared).length};
      },data);
      console.log(engine.name(),result.labels,result.formats,result.separateNumbers,result.hits.length,'hits');
      assert.deepEqual(result.labels,[['영어#14',grammar],['영어#19',blank]]);
      assert.deepEqual(result.order,[1,2,14,19]);
      assert.deepEqual(result.printed,['영어#14','영어#19']);
      assert.deepEqual(result.separateNumbers,[]);
      assert.deepEqual(result.numbers,['1.','2.','3.','4.']);
      assert.deepEqual(result.hits,[10,11,12,13,14,20,21,22,23,24,30,31,32,33,34,40,41,42,43,44]);
      assert.deepEqual(result.both,[['영어#13','[1~2] '+grammar],['영어#19','[4~5] '+blank]]);
      assert.deepEqual(result.subjects,['영어','국어','행정법','행정학'].map(s=>[s+'#14',grammar]));
      assert.deepEqual(result.mixed,[['영어#14',grammar],['B#13',blank],['영어#13',grammar]]);
      assert.match(result.missing,/공통 지문이 확인되지/);
      assert.deepEqual(result.repeated,[]);
      assert.equal(result.shared,1);
      assert.equal(result.unchanged,true);
    }finally{await browser.close()}
  }
}finally{server.close()}
