import {loadPrintFont,printFont} from './print-font.js';
import {loadLibrary} from './export.js';
import {topicName,pageLabel} from './guide-catalog.js';
import {studyDay} from './study-events.js';
import {fitOxLayout} from './ox-layout.js';

const pt=72/25.4,pixelsPerMm=12,W=210,H=297,margin=14,column=85,top=28,limit=277;
const two=n=>String(n).padStart(2,'0');
const code=p=>p.id.slice(0,5).toUpperCase();
const formatDay=p=>studyDay(p.created).replaceAll('-','.');
export function oxFilename(p,key){
  return 'Yu-study-'+p.subject+'-선지OX-'+formatDay(p)+'-'+code(p)+'-'+(key?'정답해설':'문제지')+'.pdf';
}
function wrap(text,measure,width){
  const lines=[];
  for(const part of text.split('\n')){
    let rest=Array.from(part.trim());
    while(rest.length){
      let lo=0,hi=rest.length+1;
      while(hi-lo>1){
        const mid=(lo+hi)>>1;
        if(measure(rest.slice(0,mid).join(''))<=width)lo=mid;else hi=mid;
      }
      let cut=Math.max(1,lo);
      if(cut<rest.length){
        const gap=rest.lastIndexOf(' ',cut);
        if(gap>cut*.60)cut=gap;
        while(cut>1&&(/[.,?!。:;」』”’〉)％%]/u.test(rest[cut])||/[「『“‘〈(]/u.test(rest[cut-1])))cut--;
      }
      lines.push(rest.splice(0,cut).join('').trimEnd());
      while(rest[0]===' ')rest.shift();
    }
  }
  return lines;
}
function blocksFor(item,key){
  const blocks=[];
  const append=(text,size,line,gap,bold=false)=>{
    if(text)blocks.push({text,size,line,gap,bold});
  };
  if(key){
    // A mixed question's main topic is not evidence for this statement.
    if(item.pages?.length){
      for(const guide of item.pages)append(topicName(guide)+'  ·  '+pageLabel(guide),9.15,4.7,1,true);
    }else append(item.heading,9.15,4.7,1,true);
    append(item.reason,9.75,5.35,1.65);
    const form=item.form?.trim()?.replace(/\s*책형$/u,'');
    const source=[item.source,form&&!item.source.includes(form+'책형')?form+'책형':'',
      '원문 '+item.ref.number+'번  ·  선지 '+item.ref.option].filter(Boolean).join('  ·  ');
    append(source,7.9,4.15,0);
  }else{
    append(item.heading,9.1,4.7,1.35,true);
    append(item.context,9.2,4.95,2.2);
    append(item.statement,10.1,5.55,0);
  }
  return blocks;
}
// Millimetres. Change only white space, leaving type sizes and line
// leading unchanged. The rule sits in the blank space between entries.
const writing={head:6.5,tail:11,trim:0,rule:3.4};
const keySpaces=[
  {head:6.5,tail:6,trim:0,rule:3.4},
  {head:6.1,tail:5.35,trim:.45,rule:2.95},
  {head:5.8,tail:4.8,trim:.7,rule:2.55}
];
const gapAfter=(block,space)=>Math.max(0,block.gap-space.trim);
function heights(groups,space){
  return groups.map(blocks=>blocks.reduce((h,b)=>h+b.lines.length*b.line+gapAfter(b,space),space.head+space.tail));
}
export async function makeOxPdf(items,paper,key,{signal,progress}={}){
  if(!items.length||items.length>100||items.some(x=>x.subject!==paper.subject))throw Error('같은 과목의 선지를 1~100개 선택해 주세요.');
  const {PDFDocument,PrintScaling}=await loadLibrary();
  const name=paper.subject+'   선지 OX',day=formatDay(paper)+'    /    '+code(paper);
  const subtitle=key?'정답과 해설':'문제지',footer=key?'출제 당시 기준  ·  검토일은 각 문항에 표시':'각 문장이 옳으면 O, 틀리면 X에 표시하세요.';
  const questions=items.map(x=>blocksFor(x,false)),answers=items.map(x=>blocksFor(x,true));
  const groups=key?answers:questions;
  await loadPrintFont([name,subtitle,day,footer,'Yu: study 0123456789 O X 문항',...[...questions,...answers].flat().map(b=>b.text)].join(''));
  const pdf=await PDFDocument.create();
  pdf.setTitle(name+'  ·  '+subtitle+'  ·  '+day);
  if(PrintScaling?.None)pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const canvas=document.createElement('canvas');
  canvas.width=W*pixelsPerMm;canvas.height=H*pixelsPerMm;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('인쇄용 화면을 만들 수 없어요. 다른 PDF를 닫고 다시 시도하세요.');
  // Measure and paint in native pixels. Fractional CSS fonts in mm round
  // differently on WebKit, which can wrap Korean at a different position.
  const font=(size,bold)=>{ctx.font=(bold?'600 ':'400 ')+size*pixelsPerMm/pt+'px '+printFont};
  const measure=str=>ctx.measureText(str).width/pixelsPerMm;
  function write(str,x,y,size,bold=false,right=false){
    font(size,bold);ctx.fillStyle='#000';ctx.textBaseline='middle';ctx.textAlign=right?'right':'left';
    ctx.fillText(str,x*pixelsPerMm,y*pixelsPerMm);
  }
  const line=(x,y,w,h=.12)=>{ctx.fillStyle='#000';ctx.fillRect(Math.round(x*pixelsPerMm),Math.round(y*pixelsPerMm),Math.max(1,Math.round(w*pixelsPerMm)),Math.max(1,Math.round(h*pixelsPerMm)))};
  try{
    for(const blocks of [...questions,...answers])for(const b of blocks){
      font(b.size,b.bold);
      b.lines=wrap(b.text,measure,column-.45);
    }
    const plan=fitOxLayout(heights(questions,writing),keySpaces.map(s=>heights(answers,s)),limit-top);
    const pages=plan.pages[key?1:0],space=key?keySpaces[plan.spacing]:writing;
    for(const [index,cols] of pages.entries()){
      signal?.throwIfAborted();
      progress?.(subtitle+'  '+(index+1)+' / '+pages.length+'쪽');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,W*pixelsPerMm,H*pixelsPerMm);
      write(name,margin,15,13,true);
      write(subtitle+'   ·   '+items.length+'문항',margin+40,15.5,8.65);
      write(day,W-margin,15.5,8,false,true);
      line(margin,21,W-margin*2,.23);
      let end=top;
      for(const [k,entries] of cols.entries()){
        const pad=entries.length>1?Math.min(7,(limit-top-entries.reduce((s,b)=>s+b.height,0))/(entries.length-1)):0;
        const x=k?W-margin-column:margin;
        let y=top;
        for(const {i,height} of entries){
          const start=y,blocks=groups[i];
          if(start>top)line(x,start-space.rule,column,.08);
          write(two(i+1),x,y+1.5,10.2,true);
          if(key){
            write(items[i].verdict,x+8,y+1.5,10.2,true);
            const date=items[i].checkedAt;
            if(date)write('검토 '+date.replaceAll('-','.'),x+column,y+1.5,7.7,false,true);
          }else{
            write('O',x+column-15.5,y+1.5,9.8);
            write('X',x+column-4.5,y+1.5,9.8);
          }
          y+=space.head;
          for(const b of blocks){
            for(const text of b.lines){write(text,x,y+b.line/2,b.size,b.bold);y+=b.line}
            y+=gapAfter(b,space);
          }
          end=Math.max(y,end);
          y=start+height+pad;
        }
      }
      if(cols[1].length)line(W/2,top-1,.085,Math.min(limit,end+2)-top);
      write('Yu: study',margin,285,8.1,true);
      write(footer,margin+22,285,7.8);
      write(two(index+1)+'    /    '+two(pages.length),W-margin,285,8.1,false,true);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('페이지를 저장할 수 없어요. 인쇄할 문항을 줄여 주세요.');
      signal?.throwIfAborted();
      const image=await pdf.embedPng(await blob.arrayBuffer());
      await image.embed();
      pdf.addPage([W*pt,H*pt]).drawImage(image,{x:0,y:0,width:W*pt,height:H*pt});
    }
    signal?.throwIfAborted();
    return new File([await pdf.save()],oxFilename(paper,key),{type:'application/pdf'});
  }finally{canvas.width=canvas.height=1}
}
