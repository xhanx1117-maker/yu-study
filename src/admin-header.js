import {printFont,loadPrintFont} from './print-font.js';

// Coordinates follow the same 728-point grid as the authored Korean and
// English papers. Only the small text band is bitmap; rules stay vector.
export async function adminHeader(output,page,sheet,title,canvas,black,code,training=false,topicPaper=false){
  const {width,height}=page.getSize(),u=width/728;
  const step=sheet.footerText.split(' / ')[0],subject=sheet.subject.split('').join('　');
  const round=title.match(/제\s*(\d{1,4})\s*회/u)?.[1];
  const badge=round?'제'+round+'회':'Yu: study';
  const caption=topicPaper?title.replace(/^(?:행정법|행정학)\s*·?\s*/u,'').slice(0,32):training?'취약 유형 집중':'기출 재구성 모의고사';
  const boxes=[[18,242],[468,104],[595,57],[675,35]];
  const labels=[[18,51,badge],[69,191,caption],[468,104,subject],[595,57,sheet.examCount+'문항'],[675,35,step+'쪽']];
  await loadPrintFont(labels.map(a=>a[2]).join(' '));
  const rule=(x,y,x2,y2,w)=>page.drawLine({start:{x:x*u,y:height-y*u},end:{x:x2*u,y:height-y2*u},thickness:w*u});
  const scale=4;
  async function stamp(x,y,w,h,size,text){
    canvas.width=w*scale;canvas.height=h*scale;
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    ctx.font='bold '+size+'px '+printFont;
    ctx.textAlign='center';ctx.textBaseline='alphabetic';
    const m=ctx.measureText(text);
    ctx.fillStyle='#000';
    ctx.fillText(text,w/2,(h+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,w-5);
    const image=await output.embedPng(canvas.toDataURL('image/png'));await image.embed();
    page.drawImage(image,{x:x*u,y:height-(y+h)*u,width:w*u,height:h*u});
  }
  for(const [x,w] of boxes)page.drawRectangle({x:x*u,y:height-34.5*u,width:w*u,height:17.5*u,borderColor:black,borderWidth:.85*u});
  rule(69,20,69,31.5,.7);
  for(const [x,w,text] of labels)await stamp(x,18,w,16,8.6,text);
  if(code)await stamp(272,18,64,16,8.4,code);
  rule(18,39.7,710,39.7,.84);
  if(sheet.examFirst){
    await stamp(120,48,133,31,17,subject);
    rule(134,84,239,84,1.2);
  }
}
