import {loadPrintFont,printFont} from './print-font.js';

const pt=72/25.4,px=12;
export const formats={
  b5:{label:'B5 백지',width:182,height:257,step:36,top:24,margin:12,per:12},
  ruled:{label:'B5 인쇄된 줄노트',width:182,height:257,step:5*227.75/34,top:21.75,margin:10.55,per:12},
  a4:{label:'A4 백지',width:210,height:297,step:36,top:25,margin:14,per:14}
};
export const cleanText=s=>String(s||'').replace(/\s+/gu,' ').trim();
export function linesFor(x,notes){
  const source=[cleanText(x.title),x.number+'번'];
  const evidence=['오답 '+x.count+'회',x.stage,x.reason,x.choice?'선택 '+x.choice+'번':''].filter(Boolean);
  if(!x.count)evidence.shift();
  return [x.level+' / '+x.subject+' · '+x.day,x.topic,...source,evidence.join(' · '),notes&&x.note||x.cue];
}

export async function makeSummary(items,{format='b5',window,subject,today,notes=false,signal}={}){
  if(!items.length||!Object.hasOwn(formats,format))throw Error('압축할 문항과 용지를 선택하세요.');
  const {width,height,step,top,margin,per}=formats[format],ruled=format==='ruled';
  const pages=Math.ceil(items.length/per);
  const lines=items.map(x=>linesFor(x,notes));
  const name='시험 직전  ·  '+(subject||'전체 과목'),tag=(window===1?'전날':window+'일 전')+'  /  '+items.length+'문항';
  const {loadLibrary}=await import('./export.js');
  const {PDFDocument,PrintScaling}=await loadLibrary();
  await loadPrintFont([name,tag,today,'0123456789…',...lines.flat()].join(''));
  const pdf=await PDFDocument.create();pdf.setTitle(name+'  ·  '+tag);
  if(PrintScaling?.None)pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('인쇄 화면을 만들 수 없어요. 다른 자료를 닫고 다시 시도하세요.');
  const cw=ruled?75.55:(width-2*margin-10)/2;
  function write(str,x,y,sz,lineWidth,weight=400,colour='#252525',align='left'){
    const text=cleanText(str);
    ctx.font=weight+' '+sz/pt+'px '+printFont;
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=colour;
    let label=text;
    if(ctx.measureText(label).width>lineWidth){
      const letters=Array.from(text);
      let lo=0,hi=letters.length;
      while(hi-lo>1){
        const m=(lo+hi)>>1;
        if(ctx.measureText(letters.slice(0,m).join('')+'…').width<=lineWidth)lo=m;
        else hi=m;
      }
      label=letters.slice(0,lo).join('')+'…';
    }
    ctx.fillText(label,x,y,lineWidth);
  }
  function rule(x,y,end,thickness=.14,colour='#bbb'){
    ctx.fillStyle=colour;ctx.fillRect(x,y,end-x,thickness);
  }
  try{
    for(let i=0;i<pages;i++){
      signal?.throwIfAborted();
      canvas.width=width*px;canvas.height=height*px;
      ctx.scale(px,px);ctx.fillStyle='white';ctx.fillRect(0,0,width,height);
      const page=pdf.addPage([width*pt,height*pt]),pageNo=String(i+1).padStart(2,'0');
      if(ruled){
        write(today,10.55,17.61,7.9,29.5);
        write(name,44.35,17.61,8.15,64,600);
        write(tag,113.75,17.61,7.65,41);
        write(pageNo,159.65,17.61,9.2,11);
      }else{
        write(name,margin,14,12.4,82,600);
        write(tag+'  |  '+today+'  ·  '+pageNo+' / '+pages,width-margin,14,8.4,81,400,'#444','right');
        rule(margin,21,width-margin,.26,'#383838');
      }
      for(const [k,[who,topic,title,number,history,cue]] of lines.slice(i*per,(i+1)*per).entries()){
        const col=k>=per/2,x=col?(ruled?93.75:width-margin-cw):margin,y=top+step*(k%(per/2));
        const h=ruled?step/5:6.35;
        if(!ruled&&k%(per/2))rule(x,y-1.5,x+cw);
        write(who,x,y+h*.5,8,cw-16,500,'#4a4a4a');
        write(number,x+cw,y+h*.5,8.4,15,600,'#222','right');
        write(topic,x,y+h*1.5,ruled?8.65:9.15,cw,600);
        write(title,x,y+h*2.5,7.9,cw,400,'#494949');
        write(history,x,y+h*3.5,7.9,cw);
        write(cue,x,y+h*4.5,8.1,cw,400,'#383838');
      }
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('압축 자료의 인쇄 이미지를 만들지 못했어요.');
      const image=await pdf.embedPng(await blob.arrayBuffer());
      await image.embed();page.drawImage(image,{x:0,y:0,width:width*pt,height:height*pt});
    }
    signal?.throwIfAborted();
    return new File([await pdf.save()],'Yu-study-시험직전-'+(subject||'전체')+'-'+today+'-'+format+'.pdf',{type:'application/pdf'});
  }finally{canvas.width=canvas.height=1}
}
