// All layout coordinates are PDF points measured from the top-left of an A4 sheet.
export const MM = 72 / 25.4;
export const A4 = {width:210*MM,height:297*MM};
export const sheetSize=orientation=>orientation==='landscape'?{width:A4.height,height:A4.width}:A4;
export const labelLineHeight=size=>size+4;
export const pageLabel=(number,total)=>number+' / '+total;
const captionBodyGap=5;
export const layouts = {auto:'원본 기반 자동',two:'시험지형 2단',one:'시험지형 1단',original:'원본 페이지',individual:'문항별 개별 페이지'};
export const defaults = {mode:'two',orientation:'portrait',scale:100,margin:5,gap:3,divider:true,balance:false,source:true,number:true,serial:false,
  theme:false,bookPage:false,count:false,memo:false,answers:false,sections:false,order:'current'};
export function printSettings(input={}) {
  const result={...defaults};
  for(const key of Object.keys(result)){
    if(typeof result[key]==='boolean' && typeof input?.[key]==='boolean')result[key]=input[key];
  }
  if(Object.hasOwn(layouts,input?.mode))result.mode=input.mode;
  if(input?.orientation==='landscape')result.orientation='landscape';
  if(['current','recent','oldest','year','theme','repeated'].includes(input?.order))result.order=input.order;
  for(const [key,min,max] of [['scale',50,150],['margin',5,24],['gap',1,15]]){
    const value=Number(input?.[key]);
    if(Number.isFinite(value)&&value>=min&&value<=max)result[key]=value;
  }
  // v0.3 stored the untouched defaults after every preview. Only that exact
  // combination changes to the new default; retain every customized preference.
  if(input?.mode==='auto' && input.settingsVersion===undefined && input.scale===100 && input.margin===8 && input.gap===4 &&
      Object.keys(defaults).filter(k=>!['mode','scale','margin','gap','orientation','balance'].includes(k)).every(k=>input[k]===defaults[k])){
    result.mode=defaults.mode;result.margin=defaults.margin;result.gap=defaults.gap;
  }
  return result;
}

// Keep ordinary words, blanks and answer labels together on new training
// sheets. Split a single oversized word only when it cannot fit even alone.
export function drillLines(text,width,measure,size) {
  const lines=[];
  for(const paragraph of String(text||'').split(/\r?\n/)){
    let line='';
    for(const word of paragraph.trim().split(/\s+/u)){
      if(!word)continue;
      const next=line?line+' '+word:word;
      if(measure(next,size)<=width){line=next;continue}
      if(line)lines.push(line);
      const pieces=measure(word,size)>width?wrapLines(word,width,measure,size):[word];
      line=pieces.pop()||'';
      lines.push(...pieces);
    }
    if(line)lines.push(line);
  }
  return lines;
}

export function wrapLines(text,width,measure,size) {
  const lines=[];
  for(const paragraph of String(text||'').split(/\r?\n/)){
    let line='';
    for(const char of paragraph){
      if(line && measure(line+char,size)>width){lines.push(line.trimEnd());line=''}
      line+=char;
    }
    if(line.trim())lines.push(line.trim());
  }
  return lines;
}

// Find one break between complete questions. Keep every crop's original size,
// caption offsets and reading order. Full-width appendices remain untouched.
function balanceLastColumns(pages,top,bottom,left,right,spacing){
  const i=pages.findLastIndex(page=>page.placements.some(p=>!p.wide));
  if(i<0)return;
  const lines=pages[i].placements;
  if(lines.some(p=>p.wide||!p.item)||pages[i-1]?.placements.at(-1)?.item===lines[0].item)return;
  const blocks=[];
  for(const p of lines){
    if(blocks.at(-1)?.id!==p.item)blocks.push({id:p.item,x:p.x,y:p.y,parts:[],height:0});
    const b=blocks.at(-1);
    if(b.x!==p.x)return;
    b.parts.push(p);b.height=p.y+p.h-b.y;
  }
  const total=blocks.reduce((sum,b)=>sum+b.height+spacing,0);
  let prefix=0,split=0,best=Infinity;
  for(let k=1;k<blocks.length;k++){
    prefix+=blocks[k-1].height+spacing;
    const taller=Math.max(prefix,total-prefix)-spacing;
    if(taller>bottom-top+.001||taller>best+.001)continue;
    best=taller;split=k;
  }
  if(!split)return;
  let y=top;
  for(const [k,b] of blocks.entries()){
    if(k===split)y=top;
    for(const p of b.parts){p.x=k<split?left:right;p.y=y+(p.y-b.y)}
    y+=b.height+spacing;
  }
}

export function planWorkbook(items, input, measure=(text,size)=>[...text].length*size*.78){
  const options=printSettings(input), margin=options.margin*MM,gap=options.gap*MM,gutter=3*MM;
  const sheet=sheetSize(options.orientation),footer={baseline:sheet.height-margin,size:8};
  const top=margin+22,bottom=footer.baseline-footer.size-8,full=sheet.width-2*margin,colWidth=(full-gutter)/2;
  const requested=options.scale/100, pages=[];
  let page, band, ends, column, subject,examCount;
  function newPage(){
    const first=!page||page.subject!==subject;
    page={placements:[],dividers:[],notes:[],subject};pages.push(page);band=top;ends=[top,top];column=0;
    if(examCount){
      page.examCount=examCount;page.examFirst=first;
      // Leave room for the first-column title and for a separate grading
      // number if a scanned prefix cannot be replaced without losing ink.
      ends=[first?89:46,46];band=33;
    }
  }
  function nextSlot(wide){if(!wide&&column===0){column=1}else newPage()}
  function position(wide){return wide?Math.max(...ends):ends[column]}
  function space(wide,needed){
    const start=examCount?46:top;
    while(position(wide)+needed>bottom+.01 && (position(wide)>start+.01 || (!wide&&column===0))) nextSlot(wide);
  }
  function draw(wide,placement){
    const y=position(wide), x=margin+(!wide&&column===1?colWidth+gutter:0);
    page.placements.push({...placement,x,y,wide});
    if(!wide&&options.divider){
      let rule=page.dividers.find(rule=>rule.start===band);
      if(!rule){rule={start:band,end:y};page.dividers.push(rule)}
      rule.end=Math.max(rule.end,y+placement.h);
    }
    if(wide){
      const rule=page.dividers.find(rule=>rule.start===band);
      if(rule)rule.end=y;
      band=y+placement.h;ends=[band,band];column=0;
    }
    else ends[column]=y+placement.h;
  }
  function advance(wide,distance){
    if(wide){band=Math.max(...ends)+distance;ends=[band,band];column=0}
    else ends[column]+=distance;
  }
  function blockLabels(item,width){
    const lines=[];
    for(const label of item.labels||[]){
      if(label.role==='instruction'){
        const size=9.2;
        for(const line of drillLines(label.text.replace(/\s+\(다툼/u,'\n(다툼'),width-20,measure,size))
          lines.push({kind:'label',text:line,role:label.role,size,h:14});
        continue;
      }
      const size=label.role==='section'?11:label.role==='exam'?10:label.role==='memo'?8:7;
      for(const line of wrapLines(label.text,width,measure,size)) lines.push({kind:'label',text:line,role:label.role,size,h:labelLineHeight(size)});
    }
    if(lines.length && item.parts.length)lines.at(-1).h+=captionBodyGap;
    return lines;
  }
  for(const item of items){
    subject=item.subject;examCount=item.examCount;
    if(!page || subject!==page.subject || ((options.mode==='individual'||options.mode==='original'||item.newPage)&&page.placements.length))newPage();
    // Scale the source sheet to the target paper first. A B4 half-column is
    // consequently still a half-column on A4. View zoom and raster DPI never enter here.
    const paperScale=p=>p.pageWidth && p.pageHeight
      ? Math.min(1,sheet.width/p.pageWidth,sheet.height/p.pageHeight) : 1;
    const normalized=p=>paperScale(p)*requested;
    const wide=['one','individual','original'].includes(options.mode)||item.full ||
      item.parts.some(p=>(options.mode==='auto'&&p.oneColumn) ||
        p.width*normalized(p)>colWidth*1.3 && (p.oneColumn||!p.pageWidth||p.width>.67*p.pageWidth));
    const usable=wide?full:colWidth;
    const captions=blockLabels(item,usable),labelHeight=captions.reduce((n,l)=>n+l.h,0);
    const tiles=[];
    for(const part of item.parts){
      const target=normalized(part);
      // All crops from one source column share its fit, including narrower questions.
      const laneWidth=!wide && part.laneWidth ? Math.max(part.width,part.laneWidth) : part.width;
      let scale=Math.min(target,usable/laneWidth);
      // A very wide foldout is printed in overlapping panels rather than tiny type.
      const tiled=scale<target*.76 && !part.wholePage;
      if(tiled)scale=target;
      if(part.wholePage){
        const available=bottom-top-labelHeight;
        scale=Math.min(scale,(available>=(bottom-top)*.52?available:bottom-top)/part.height);
      }
      const stripWidth=Math.min(part.width,usable/scale);
      for(let left=0;left<part.width-.01;){
        const width=Math.min(stripWidth,part.width-left);
        tiles.push({part,left,width,scale});
        if(left+width>=part.width-.01)break;
        left+=width-Math.min(8,width*.05);
      }
    }
    // A scan may need its own number above the body, below a common passage.
    const numberSpace=t=>t.part.examNumber&&!t.left&&t!==tiles[0]?11:0;
    const fixed=labelHeight+tiles.reduce((n,t)=>n+numberSpace(t)+2,0);
    let totalHeight=fixed+tiles.reduce((n,t)=>n+t.part.height*t.scale,0);
    const capacity=bottom-(examCount?46:top);
    if(examCount&&totalHeight>capacity&&fixed<capacity){
      const factor=(capacity-fixed)/(totalHeight-fixed);
      if(factor>=.95){
        for(const t of tiles)t.scale*=factor;
        totalHeight=capacity;
      }
    }
    // A tall first item that fits a column should not skip the subject heading.
    if(page.examFirst&&!page.placements.length&&tiles.length){
      const first=tiles[0],whole=totalHeight<=capacity;
      const image=whole?totalHeight-fixed:first.part.height*first.scale;
      const heading=whole?fixed:labelHeight;
      const fit=(bottom-position(wide)-heading)/image;
      if(heading+image<=capacity+.01&&fit>=.9&&fit<1){
        if(whole){
          for(const t of tiles)t.scale*=fit;
          totalHeight=bottom-position(wide);
        }else first.scale*=fit;
      }
    }
    if(totalHeight<=capacity)space(wide,totalHeight);
    else space(wide,Math.min(capacity,labelHeight+Math.min(tiles[0]?.part.height*tiles[0]?.scale||0,100)));
    function labels(){
      captions.forEach((line,index)=>{
        const first=tiles[0];
        const keep=first && index===captions.length-1?Math.min(38,first.part.height*first.scale):0;
        space(wide,line.h+keep);draw(wide,{...line,width:usable,item:item.id});
      });
    }
    // Keep the source with its first crop when the complete first region fits a fresh slot.
    if(tiles.length&&labelHeight+tiles[0].part.height*tiles[0].scale<=capacity)space(wide,labelHeight+tiles[0].part.height*tiles[0].scale);
    labels();
    for(const tile of tiles){
      const {part,left,width,scale}=tile;
      const extra=numberSpace(tile);
      if(extra){
        space(wide,Math.min(capacity,extra+part.height*scale));
        if(position(wide)>46)advance(wide,extra);
      }
      let from=0;
      if(part.wholePage || part.height*scale<=capacity-labelHeight)space(wide,part.height*scale);
      while(from<part.height-.01){
        let room=(bottom-position(wide))/scale;
        if(room<Math.min(38/scale,part.height-from)){nextSlot(wide);continue}
        let end=Math.min(part.height,from+room);
        let overlap=0;
        if(end<part.height-.01){
          const boundary=(part.breaks||[]).filter(at=>at>from+room*.40 && at<=end).at(-1);
          if(boundary!==undefined)end=boundary;
          else overlap=Math.min(10,room*.07);
        }
        draw(wide,{kind:'crop',item:item.id,part,sourceX:left,sourceY:from,sourceW:width,sourceH:end-from,w:width*scale,h:(end-from)*scale,scale});
        if(end>=part.height-.01)break;
        from=end-overlap;nextSlot(wide);
      }
      advance(wide,2);
    }
    advance(wide,gap);
  }
  if(options.balance&&options.mode==='two')balanceLastColumns(pages,top,bottom,margin,margin+colWidth+gutter,gap+2);
  const printed=pages.filter(p=>p.placements.length),bySubject=new Map();
  for(const sheet of printed){
    const rule=sheet.dividers.at(-1),last=sheet.placements.at(-1);
    if(rule && last && rule.end>=last.y-.01 && !last.wide)rule.end=bottom;
    if(!bySubject.has(sheet.subject))bySubject.set(sheet.subject,[]);
    bySubject.get(sheet.subject).push(sheet);
  }
  // Count physical pages only after continuation pages and empty bands settle.
  // Untagged workbooks keep one continuous sequence, as do any appendices.
  for(const group of bySubject.values())group.forEach((p,i)=>{p.footerText=pageLabel(i+1,group.length)});
  return {pages:printed,margin,top,bottom,gutter,footer,width:sheet.width,height:sheet.height};
}

function dividedPassages(pages,groups){
  const seen=new Map(),split=new Set();
  for(const page of pages)for(const {item} of page.placements){
    const key=groups.get(item);
    if(key===undefined)continue;
    if(seen.has(key)&&seen.get(key)!==page)split.add(key);
    seen.set(key,page);
  }
  return split;
}

// Try a page break before reducing type. Never spend an extra sheet to
// reunite a passage, or split a different passage in the process.
// Evaluate one subject at a time so the other papers keep their layout.
export function planPrintedExam(items,options,measure){
  const plan=planWorkbook(items,options,measure);
  for(const subject of new Set(items.filter(i=>i.examCount).map(i=>i.subject))){
    const group=plan.pages.filter(p=>p.subject===subject);
    if(group.length<2)continue;
    const start=plan.pages.indexOf(group[0]);
    if(plan.pages[start+group.length-1]!==group.at(-1))continue;
    const rows=items.filter(i=>i.subject===subject);
    if(!rows.every(i=>i.examCount))continue;
    const groups=new Map(rows.filter(r=>r.passageGroup!==undefined).map(r=>[r.id,r.passageGroup]));
    const split=dividedPassages(group,groups);
    const lastCount=pages=>new Set(pages.at(-1).placements.map(p=>p.item)).size;
    // Two or three short questions on the last side can cost an extra sheet.
    // Only keep a tighter plan if it actually saves a page or reunites a set.
    const tail=lastCount(group);
    if(!split.size&&tail>3)continue;
    // Do not compound the column, heading and sheet adjustments. Compare
    // the actual crop sizes against the user's original layout.
    const minimum=new Map();
    for(const p of group)for(const t of p.placements)if(t.kind==='crop'){
      minimum.set(t.part,Math.max(minimum.get(t.part)||0,.95*t.scale));
    }
    let best=group,remaining=split.size;
    function consider(pages,next){
      if(pages.length>best.length||(tail>1&&pages.length>1&&lastCount(pages)===1))return;
      if(next.size>remaining||[...next].some(key=>!split.has(key)))return;
      if(pages.length===best.length&&next.size===remaining)return;
      if(pages.some(p=>p.placements.some(t=>t.kind==='crop'&&
        (t.sourceY>0||t.scale+.00001<minimum.get(t.part)))))return;
      best=pages;remaining=next.size;
    }
    function tryBreaks(cuts,settings){
      if(!cuts.size)return;
      const pending=new Set(cuts);
      const together=rows.map(row=>pending.delete(row.passageGroup)?{...row,newPage:true}:row);
      const {pages}=planWorkbook(together,settings,measure);
      consider(pages,dividedPassages(pages,groups));
    }
    tryBreaks(split,options);
    for(const scale of [100,98,96,95]){
      const settings={...options,gap:5,scale};
      const {pages}=planWorkbook(rows,settings,measure);
      const cuts=dividedPassages(pages,groups);
      consider(pages,cuts);
      // The tighter layout may move the break to a different reading set.
      if(pages.length<best.length||remaining)tryBreaks(cuts,settings);
    }
    if(best!==group)plan.pages.splice(start,group.length,...best);
  }
  return plan;
}
