import {drillLines} from './workbook-layout.js';

// Use the same portrait grid as a mock exam. Only prompt and choices enter the layout.
export const form={width:728,height:1031,left:[17,371],column:338,top:51,first:97,bottom:980,size:11.2,line:17.75};
const marks='①②③④',edge=21,right=336,begin=31,end=326;
const text=(value,x,w,extra={})=>({value,x,w,...extra});

export function questionRows({prompt,choices,subject},number,measure){
  const rows=[];
  function add(parts,props={}){
    rows.push({parts,height:form.line,...props});
  }
  function paragraph(value,x,limit,label,props={},indent=0){
    const lines=drillLines(value,limit-x-indent,measure,form.size);
    for(const [i,line] of lines.entries()){
      const parts=i===0&&label?[label]:[],start=i===0?x+indent:x;
      parts.push(text(line,start,limit-start,{justify:i<lines.length-1}));
      add(parts,props);
    }
  }
  const [stem,...body]=prompt.trim().split(/\r?\n/u).map(x=>x.trim()).filter(Boolean);
  paragraph(stem,edge,right,text(number+'.',0,16,{align:'right'}),{stem:true});
  let box=0;
  function startBox(title){
    box++;
    add(title?[text(title,begin,end-begin,{align:'center'})]:[],{box,height:title?17:8,legend:!!title,opening:true});
  }
  function closeBox(){add([],{height:6,box,closing:true})}
  const outline=/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\./u;
  const hasOutline=body.some(s=>outline.test(s))&&stem.includes('개요');
  const focus=stem.match(/‘([^’]{1,16})’/u)?.[1];
  const english=subject==='영어';
  const speakers=english?body.map(s=>s.match(/^([^|]{1,20}?)\s*\|\s*(.+)$/u)):[];
  const nameWidth=Math.max(0,...speakers.map(m=>m?measure(m[1])+9:0));
  for(const [index,line] of body.entries()){
    if(english){
      // Keep the given sentence separate from the passage or shuffled paragraphs.
      if(index===1&&/^주어진 (?:문장|글)/u.test(stem)){closeBox();add([],{height:4});startBox('')}
      if(!box)startBox('');
      const speaker=speakers[index];
      if(speaker&&nameWidth<95){
        paragraph(speaker[2],begin+nameWidth,end,text(speaker[1],begin,nameWidth-5),{box});continue;
      }
      const price=line.match(/^(.+?)\s{2,}(\$[\d.,]+|Free)$/iu);
      if(price&&measure(price[1])<202&&measure(price[2])<72){
        add([text(price[1],begin+5,205),text(price[2],begin+213,80,{align:'center'})],{box,table:true,height:21});continue;
      }
      if(index===0&&line.length<55&&/^[A-Z][A-Z\s•–-]+$/u.test(line)&&measure(line)<end-begin){
        add([text(line,begin,end-begin,{align:'center'})],{box,height:23});continue;
      }
      const block=line.match(/^(\([A-Z]\))\s+(.+)$/u);
      if(block){
        const gap=measure(block[1])+5;
        paragraph(block[2],begin+gap,end,text(block[1],begin,gap-3),{box});continue;
      }
      paragraph(line,begin,end,null,{box,focus});continue;
    }
    const title=line.match(/^\[([^\]]{1,18})\]$/u);
    if(title){
      if(box)closeBox();
      startBox('〈'+title[1]+'〉');continue;
    }
    if(!box)startBox(hasOutline?'〈개요〉':'');
    const pair=line.match(/^[•○]\s*(.+?)\s{2,}(\d[\d,.]*\S*)$/u);
    if(pair&&measure(pair[1])<202&&measure(pair[2])<72){
      add([text(pair[1],begin+5,205),text(pair[2],begin+213,80,{align:'center'})],{box,table:true,height:21});
      continue;
    }
    const slot=line.match(/^(\d+\.)\s*(\([가-힣]\))$/u);
    if(slot&&hasOutline){
      add([text(slot[1],begin+12,18),text(slot[2],begin+35,130,{align:'center',slot:true})],{box});continue;
    }
    if(/^(?:[•○]\s*)?\(?_{4,}\)?$/u.test(line)){
      add([text(line.match(/^[•○]/u)?.[0]||'',begin,14),text('',begin+17,226,{slot:true})],{box,height:21});continue;
    }
    const label=line.match(/^([•○]|\([가-힣A-Z]\)|\d+\.|[갑을병정무기경신임계]|가설\s*[갑을병정]|주제)\s+(.+)$/u);
    if(label){
      const item=label[1],x=begin+(hasOutline&&/^\d/u.test(item)?12:0);
      const gap=measure(item)+5;
      if(gap<90){
        paragraph(label[2],x+gap,end,text(item,x,gap-3),{box});continue;
      }
    }
    const conclusion=line.startsWith('따라서')&&body.some(s=>/^[•○]/u.test(s));
    if(conclusion)add([],{box,height:6,separator:true});
    paragraph(line,begin,end,null,{box,focus},outline.test(line)||conclusion?0:11);
  }
  if(box)closeBox();
  if(choices.every(v=>!v.includes('\n')&&measure(v)<56)){
    add(choices.flatMap((choice,i)=>[text(marks[i],edge+79*i,13),text(choice,edge+16+79*i,62)]),{choices:true});
  }else{
    for(const [i,choice] of choices.entries()){
      const segments=choice.trim().split(/\r?\n|[ \t]{2,}(?=\([가-힣]\))/u).filter(t=>t.trim());
      for(const [j,segment] of segments.entries()){
        paragraph(segment,edge+16,right,j?null:text(marks[i],edge,14),{choice:i,focus:stem.includes('의미')?focus:undefined});
      }
    }
  }
  return rows;
}

function sections(rows,number){
  const parts=[];
  const limit=form.bottom-form.first;
  let item={number,rows:[],height:0};
  for(const row of rows){
    if(item.height+row.height>limit){
      // Only unusually long items need a continuation. Never cut a line in half.
      const tail=item.rows.splice(-2),height=tail[0].height+tail[1].height;
      item.height-=height;parts.push(item);
      item={number,continued:true,rows:tail,height:form.line+height};
    }
    item.rows.push(row);item.height+=row.height;
  }
  parts.push(item);
  return parts;
}

// Minimize column count first, then balance remaining space without reordering.
export function planKoreanDrill(items,measure){
  const parts=items.flatMap((v,i)=>sections(questionRows(v,i+1,measure),i+1));
  const best=new Array(parts.length+1),gap=23;
  best[parts.length]={cost:0};
  for(let i=parts.length-1;i>=0;i--){
    const top=i===0?form.first:form.top;
    let end=top;
    for(let k=i;k<parts.length;k++){
      end+=parts[k].height+(k===i?0:gap);
      if(end>form.bottom)break;
      const cost=best[k+1].cost+1e10+(form.bottom-end)**2;
      if(!best[i]||cost<best[i].cost)best[i]={cost,to:k+1,free:form.bottom-end};
    }
  }
  const columns=[];
  for(let i=0;i<parts.length;){
    const {to,free}=best[i],section=parts.slice(i,to);
    let y=i===0?form.first:form.top;
    const spacing=gap+Math.min(35,free/Math.max(1,section.length-1));
    columns.push(section.map(part=>{
      const item={...part,y};y+=part.height+spacing;return item;
    }));
    i=to;
  }
  return columns;
}
