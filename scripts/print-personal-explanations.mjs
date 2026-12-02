import path from 'node:path';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {displayedAnswer,explanationView} from '../src/explanation-presentation.js';
import {comparisonDate, packageItems} from '../src/personal-model.js';
import {sourceHtml} from '../src/question-markup.js';

// Private inputs and PDFs belong outside the public site. Takes a checked
// personal batch (or a package ZIP) and its matching private paper catalogue.
const [input, catalogPath, destination, figureDirectory] = process.argv.slice(2);
if (!input || !catalogPath || !destination) {
  throw Error('Usage: node scripts/print-personal-explanations.mjs <package.json|package.zip> <catalog.json> <output directory>');
}
const output = path.resolve(destination);
const project = path.resolve(import.meta.dirname, '..');
if (!path.relative(project, output).startsWith('..'+path.sep) && path.parse(output).root === path.parse(project).root) {
  throw Error('개인 해설 PDF는 공개 프로젝트 폴더 밖에 저장하세요.');
}
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const papers = new Map((Array.isArray(catalog) ? catalog : catalog.papers).map(p => [p.id, p]));
const figures=figureDirectory?JSON.parse(await readFile(path.join(figureDirectory,'index.json'),'utf8')):{};
const batches = [];
if (/\.zip$/i.test(input)) {
  const zip = await JSZip.loadAsync(await readFile(input));
  for (const entry of Object.values(zip.files).filter(e => /^batches\/[^/]+\.json$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (!entry.dir) batches.push(JSON.parse(await entry.async('string')));
  }
} else batches.push(JSON.parse(await readFile(input, 'utf8')));
if (!batches.length) throw Error('개인 해설 배치가 없습니다.');
const groups = new Map(), ids = new Set();
for (const batch of batches) for (const item of packageItems(batch)) {
  const p = papers.get(item.paperId), qid = item.questionIds?.[0];
  if (!p || !qid || ids.has(qid) || p.subject !== item.subject || (p.form||'') !== item.form ||
      !Number.isInteger(item.number) || item.number < 1 || item.number > p.count || item.asOf !== comparisonDate) {
    throw Error('문항 ID·과목·시험·책형·기준일을 확인하세요.');
  }
  ids.add(qid);
  if (!groups.has(p.id)) groups.set(p.id, []);
  groups.get(p.id).push(item);
}
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const paragraph = (v, cls='') => v ? '<p class="'+cls+'">'+escape(v)+'</p>' : '';
const css = `
  *{box-sizing:border-box}html{color:#201f26;font:10pt/1.6 "Malgun Gothic","Apple SD Gothic Neo","Noto Sans CJK KR",sans-serif}
  body{margin:0}header{border-bottom:1.2pt solid #52476b;padding-bottom:10pt;margin-bottom:16pt}
  h1,h2,h3,p{margin:0}h1{font-size:19pt;margin:2pt 0 5pt;line-height:1.35}
  h2{font-size:13pt;line-height:1.42;break-after:avoid}h3{font-size:10pt;break-after:avoid}
  p,li{white-space:pre-wrap;overflow-wrap:anywhere;orphans:2;widows:2}
  .eyebrow,.meta,.refs{font-size:8.5pt;color:#4e4957}.meta{margin-top:4pt}
  article+article{border-top:.55pt solid #cdc9d2;margin-top:14pt;padding-top:12pt}
  .lead{font-weight:600;margin:5pt 0;break-after:avoid}.passage{border-left:2pt solid #b7adca;padding-left:8pt;margin:5pt 0}
  .key{display:flex;align-items:center;gap:4pt;font-size:9pt;font-weight:700;margin:6pt 0;break-after:avoid}
  .answer-number{display:inline-grid;place-items:center;width:16pt;height:16pt;border-radius:50%;background:#23674d;color:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  .concept{font-size:12.5pt;margin-bottom:4pt}.body{font-size:10.5pt;margin-bottom:5pt}
  .choice{margin:4pt 0}.choice strong{font-size:9.5pt}.choice p{margin:1pt 0 2pt 13pt}
  .correction,.takeaway{margin-top:6pt}.refs{margin-top:5pt}.date{font-variant-numeric:tabular-nums}
  .question-table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:9.5pt}
  .question-table td{border:.5pt solid #bbb;padding:3pt 5pt;vertical-align:top;overflow-wrap:anywhere}
  figure{margin:5pt 0;break-inside:avoid}figure img{display:block;max-width:100%;width:auto;height:auto;max-height:112mm}
  figcaption{font-size:8pt;color:#575362}
`;
function article(item,figure){
  const n=explanationView({...item,personalExplanation:true,origin:'개인 학습 해설'});
  const answer=displayedAnswer({answer:item.answer},[]);
  const key=answer.numbers.length?answer.numbers.map(v=>'<b class="answer-number">'+escape(v)+'</b>').join(' '):escape(answer.value);
  const parts=item.sourceParts||[], choices=parts.length?parts.slice(3):item.sourceChoices||[];
  const block=(value,cls)=>value?'<div class="'+cls+'">'+sourceHtml(value,Boolean(figure))+'</div>':'';
  return '<article><h2>'+escape(item.number)+'번</h2>'+
    block(parts[0],'passage')+block(parts[1]||item.sourceText,'lead')+block(parts[2],'passage')+(figure||'')+
    '<div class="key">출제 당시 공식 정답 '+key+'</div><h3 class="concept">'+escape(n.title)+'</h3><h3>정답 근거</h3>'+paragraph(n.body,'body')+
    (n.options.length?'<h3>선지별 해설</h3>':'')+
    n.options.map(o=>'<div class="choice"><strong>'+escape(o.number+'번 선지 · '+o.ox)+(choices[o.number-1]?' · '+sourceHtml(choices[o.number-1]):'')+'</strong>'+paragraph(o.reason)+'</div>').join('')+
    (n.takeaway?'<div class="takeaway"><h3>핵심 정리</h3>'+paragraph(n.takeaway)+'</div>':'')+
    (n.law.length?'<h3>출제 당시와 기준일</h3>':'')+n.law.map(l=>paragraph(l,'correction')).join('')+
    '<div class="refs"><h3>근거와 검토 정보</h3>'+paragraph(n.dates.join(' · '),'date')+n.sources.map(v=>paragraph(v)).join('')+'</div></article>';
}
const browser=await chromium.launch({headless:true,executablePath:process.env.YU_CHROME_PATH||undefined});
try {
  await mkdir(output,{recursive:true});
  const indexPath=path.join(output,'pdf-index.json');
  const previous=await readFile(indexPath,'utf8').then(JSON.parse).catch(()=>({exams:[]}));
  const cache=new Map(previous.exams.map(entry=>[entry.paperId,entry]));
  const hash=value=>createHash('sha256').update(value).digest('hex');
  const template=hash(await readFile(new URL(import.meta.url)))+hash(await readFile(new URL('../src/explanation-presentation.js',import.meta.url)))+
    hash(await readFile(new URL('../src/question-markup.js',import.meta.url)));
  const page=await browser.newPage({locale:'ko-KR'});
  await page.route('**/*', route=>route.abort());
  const manifest=[];
  for(const [id,items] of groups) {
    const p=papers.get(id);items.sort((a,b)=>a.number-b.number);
    if(new Set(items.map(i=>i.number)).size!==items.length)throw Error('중복 문항 번호 · '+id);
    const media=new Map();
    for(const item of items){
      const id=item.questionIds[0],fig=figures[id];
      if(!fig){
        if(item.originalRegions?.length||item.sourceParts?.some(v=>/\[\[IMG:\d+\]\]/.test(v)))throw Error('원본 지문·그림 확인 필요 · '+id);
        continue;
      }
      if(fig.sourceFileHash!==p.pdfHash||path.basename(fig.file)!==fig.file||!fig.file.endsWith('.png'))throw Error('원본 그림 식별 정보 불일치 · '+id);
      const image=await readFile(path.join(figureDirectory,fig.file));
      media.set(id,'<figure><img alt="원문 지문·그림" src="data:image/png;base64,'+image.toString('base64')+'"><figcaption>문제지 원본 · '+escape(fig.page)+'쪽</figcaption></figure>');
    }
    const fingerprint=hash(JSON.stringify([template,p.title,p.year,p.subject,p.form,p.count,items,[...media.values()].map(hash)]));
    const saved=cache.get(id);
    if(saved?.fingerprint===fingerprint && path.basename(saved.file)===saved.file &&
       await readFile(path.join(output,saved.file)).then(bytes=>hash(bytes)===saved.pdfHash).catch(()=>false)) {
      manifest.push(saved);continue;
    }
    const title=[p.title,p.form && p.form+'책형'].filter(Boolean).join(' · ');
    const covered=items.map(i=>i.number).join(', ');
    const html='<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>'+escape(title+' · 개인 학습 해설')+'</title><style>'+css+'</style></head><body>'+
      '<header><p class="eyebrow">Yu: study 개인 학습 해설</p><h1>'+escape(title)+'</h1>'+
      paragraph([p.subject,p.year && p.year+'년',comparisonDate+' 기준'].filter(Boolean).join(' · '),'meta')+
      paragraph('수록 '+items.length+' / '+p.count+'문항'+(items.length<p.count?' · 원문 번호 '+covered:''),'meta')+'</header>'+
      items.map(item=>article(item,media.get(item.questionIds[0]))).join('')+'</body></html>';
    await page.setContent(html);await page.evaluate(()=>document.fonts.ready);
    const filename=(p.title+' '+(p.form||'')+' '+id).replace(/[/\\:*?"<>|\x00-\x1f]/g,'_').slice(0,160)+'.pdf';
    const pdf=await page.pdf({path:path.join(output,filename),format:'A4',printBackground:true,displayHeaderFooter:true,headerTemplate:'<span></span>',
      footerTemplate:'<div style="width:100%;text-align:center;color:#59555f;font:9px Arial"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      margin:{top:'15mm',bottom:'17mm',left:'16mm',right:'16mm'}});
    manifest.push({paperId:id,file:filename,questionIds:items.map(i=>i.questionIds[0]),numbers:items.map(i=>i.number),fingerprint,pdfHash:hash(pdf)});
  }
  await writeFile(indexPath,JSON.stringify({asOf:comparisonDate,exams:manifest},null,2)+'\n');
  console.log('PDF '+manifest.length+'개 · '+ids.size+'문항');
} finally {await browser.close();}
