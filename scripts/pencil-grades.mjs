// Transparent red-pencil strokes for the iPad canvas and annotated PDFs.
// Build them once. No randomized drawing, filtering or noise at scroll time.
import {deflateSync} from 'node:zlib';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const edge=256;
const unit=edge/40;
const clamp=x=>Math.max(0,Math.min(1,x));
function field(seed){
  let value=seed;
  return ()=>((value=(Math.imul(1664525,value)+1013904223)>>>0)/4294967296);
}
export function gradePigment(circle,variant){
  const random=field(781+variant*527+(circle?271:0));
  const tilt=random()*.13-.065,phase=random()*Math.PI*2,phase2=random()*Math.PI*2;
  // Start inside the lower-right gap. Sweep under, round the left shoulder,
  // then lift in a single outward flick. Keep the tail clear of the start.
  const arc=[
    [4.9+random()-.5,10.6],[-2.3,15.1],[-8.9,16.3],[-12.8,12],
    [-16.8,7.8],[-14.8,-.5],[-11.8,-5],[-7.8,-10.9],[-1,-14.7],[4.1,-14.7],
    [11,-14.7],[15.1,-10.1],[15.1,-3],[15.1,3.8],[11.3,11.5],[7.1+random()-.5,18.4]
  ].map(([x,y])=>[x+random()*.88-.44,y+random()*.88-.44]);
  const bend=random()*2.2-1.1;
  const n=circle?900:430,mass=new Float32Array(edge*edge);
  for(let j=0;j<=n;j++){
    const t=j/n;
    const inking=circle?Math.min(.76+t*7,1,Math.pow((1-t)*6.75,1.2)):Math.min(.61+t*4,1,Math.pow((1-t)*5,.84));
    if(!inking)continue;
    let x,y,pressure;
    if(circle){
      const segment=Math.floor(t*5),u=t*5-segment,v=1-u,i=3*segment;
      const at=k=>v**3*arc[i][k]+3*v*v*u*arc[i+1][k]+3*u*u*v*arc[i+2][k]+u**3*arc[i+3][k];
      y=at(1)+.13*Math.sin(t*21+phase);
      x=at(0)+tilt*y+.12*Math.cos(t*25+phase2);
      pressure=.97+.079*Math.cos(t*15+phase)+.055*Math.sin(t*23+phase2);
    }else{
      const offset=Math.sin(t*Math.PI)*bend+Math.sin(t*Math.PI*2+phase)*.17;
      x=-15.2+30.4*t+offset;
      y=15.2-30.4*t+offset;
      pressure=1.14+.19*Math.sin(t*5+phase)+.10*Math.cos(t*15+phase2);
    }
    const radius=pressure*inking*unit;
    x=(20+x)*unit;y=(20+y)*unit;
    for(let b=Math.max(0,Math.floor(y-radius*1.2));b<edge&&b<y+radius*1.2;b++){
      for(let a=Math.max(0,Math.floor(x-radius*1.2));a<edge&&a<x+radius*1.2;a++){
        const u=a+.5-x,v=b+.5-y;
        const distance=Math.sqrt(u*u+v*v)/radius;
        const tooth=1-.16*Math.cos(distance*19+phase2)-.05*Math.sin(distance*12+phase);
        const density=clamp((1.16-distance)*2.1)*tooth*(.42+.58*inking);
        const i=b*edge+a;
        if(density>mass[i])mass[i]=density;
      }
    }
  }
  // Wax skips the valleys of the paper. Use two grain sizes so that a
  // zoomed mark still has fine flecks and a fitted one retains soft edges.
  const paper=Array.from({length:edge*edge/4},random);
  const pixels=Buffer.alloc(mass.length*4);
  for(let i=0;i<mass.length;i++){
    if(!mass[i])continue;
    const grain=paper[(i>>9)*128+((i%edge)>>1)],speck=random();
    const level=.73+grain*.27+speck*.22;
    const scatter=clamp((grain*.55+speck*.45-.12)*4.5);
    const pigment=clamp(mass[i]*level)*(.18+.82*scatter);
    const at=i*4;
    pixels[at]=216+Math.floor(grain*12);
    pixels[at+1]=4+Math.floor(grain*10);
    pixels[at+2]=11+Math.floor(grain*12);
    pixels[at+3]=Math.round(254*pigment);
  }
  return pixels;
}

function u32(value){const b=Buffer.alloc(4);b.writeUInt32BE(value>>>0);return b}
function chunk(name,data){
  const part=Buffer.concat([Buffer.from(name),data]);
  let crc=-1;
  for(const byte of part){
    crc^=byte;
    for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return Buffer.concat([u32(data.length),part,u32(~crc)]);
}
function png(pixels){
  const stride=edge*4,rows=Buffer.alloc((stride+1)*edge);
  for(let i=0;i<edge;i++)pixels.copy(rows,i*(stride+1)+1,i*stride,(i+1)*stride);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Buffer.concat([u32(edge),u32(edge),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
export async function buildGradePencils(dist){
  const folder=join(dist,'grade-ink');
  await mkdir(folder,{recursive:true});
  for(const kind of ['ring','slash'])for(let i=0;i<8;i++){
    await writeFile(join(folder,kind+i+'.png'),png(gradePigment(kind==='ring',i)));
  }
}
