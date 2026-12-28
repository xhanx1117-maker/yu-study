// Generated only for our isolated iPad simulator and browser tests.
import {PDFDocument, StandardFonts, rgb, degrees} from 'pdf-lib'
import {writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const where=process.argv[2];
if(!where)throw Error("fixture output directory");
await mkdir(where,{recursive:true});
const samples=[
 ["Which word completes the sentence?","The library will _____ the new reading room","to residents on Friday.","open","opens","opening","opened",1],
 ["What should visitors do first?","Pick up a map at the desk before you join","the garden tour. Keep it for the return trip.","Join the afternoon tour.","Collect a map.","Return the map.","Leave the garden.",2],
 ["Choose the closest meaning of 'brief'.","The chair gave a brief account of the plan","and then opened the floor for questions.","late","unusual","short","personal",3],
 ["When can a resident collect a parcel?","The desk is open from 9 to 5 on weekdays.","It closes between noon and one for lunch.","At noon on Monday.","On Saturday morning.","At six on Tuesday.","At two on Friday.",4],
 ["Which word completes the sentence?","Neither of the reports _____ the changes","made to the original schedule.","mention","mentions","mentioning","to mention",2],
 ["Why was the meeting moved?","The town hall roof is under repair, so we","will meet in the local school library.","The hall is being repaired.","The class begins early.","The library is closed.","The hall is too small.",1],
 ["What does the notice ask readers to do?","We are counting local birds this weekend.","Please send us a list of any you spot.","Adopt a bird.","Stay indoors.","Buy a notebook.","Report birds they see.",4],
 ["How will volunteers be contacted?","We will send an email to each volunteer.","Check your inbox again on Thursday.","By phone.","By letter.","By email.","In person.",3],
 ["What is the purpose of this notice?","A water pipe has broken in the west wing.","Access is restricted until it is fixed.","To announce a closure.","To request a donation.","To advertise a tour.","To invite new staff.",1],
 ["What has changed since last week?","The route is still the same, but the first","bus now leaves ten minutes earlier.","The first stop.","The departure time.","The price of a ticket.","The number of buses.",2]
];
const pdf=await PDFDocument.create();
const body=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold),sans=await pdf.embedFont(StandardFonts.Helvetica);
const anchors=[],items=[];
const W=1000,H=1414;
for(let p=1;p<=2;p++){
 const page=pdf.addPage([W,H]);
 const print=(text,x,y,font=body,size=20)=>page.drawText(text,{x,y:H-y,size,font,color:rgb(.08,.08,.09)});
 const line=(x,y,a,b,w=.6)=>page.drawLine({start:{x,y:H-y},end:{x:a,y:H-b},thickness:w,color:rgb(.48,.48,.49)});
 print('Yu: study',36,43,bold,24); print('ENGLISH     /     PRACTICE',426,40,sans,12);
 print('FORM  A      '+p+' / 2',862,40,sans,13);
 line(34,60,966,60,1);line(500,76,500,1358);
 for(let i=0;i<10;i++){
  const n=(p-1)*10+i+1, left=i<5?36:526, right=left+432,top=97+i%5*258;
  const row=samples[(i+(p-1)*4)%10];
  const size=n===19?5:4,answer=p===1?row[7]:(row[7]+1)%4+1;
  const vals=row.slice(3,7);
  if(p===2)vals.push(...vals.splice(0,2));
  if(size===5)vals.push("In the staff lounge.");
  print(n+'.',left,top,bold,19);print(row[0],left+33,top,bold,19);
  line(left+33,top+17,right,top+17);line(left+33,top+17,left+33,top+79);
  line(right,top+17,right,top+79);line(left+33,top+79,right,top+79);
  print(row[1],left+43,top+42,body,19);print(row[2],left+43,top+65,body,19);
  anchors.push([n,0,p,left+(n>9?12:7),top-7,n>9?24:15,17,W,H]);
  vals.forEach((v,j)=>{
    const x=left+43,y=top+102+27*j;
    page.drawCircle({x,y:H-y,size:8.5,borderWidth:.9,borderColor:rgb(.15,.15,.15)});
    print(String(j+1),x-3.7,y+4.3,sans,13);
    print(v,x+17,y+6,body,19);
    anchors.push([n,j+1,p,x,y,17,17,W,H]);
  });
  items.push({text:n+'. '+row[0]+'\n'+row.slice(1,3).join(' ')+'\n'+vals.map((s,j)=>'①②③④⑤'[j]+' '+s).join('\n'),
    regions:[{page:p,x:(left-5)/W,y:(top-23)/H,w:448/W,h:247/H}],answer:String(answer)});
 }
 line(34,1370,966,1370);print('SIMULATOR    /    SAMPLE',36,1393,sans,11);
 // Test with native print sizes independent of the ink coordinate space.
 const w=p===1?728:595.28, h=p===1?1031:841.89;
 page.scaleContent(w/W,h/H);
 if(p===1)page.setSize(w,h);
 else{page.setSize(w+48,h+50);page.translateContent(21,23);page.setCropBox(21,23,w,h)}
}
const bytes=await pdf.save();const digest=createHash('sha256').update(bytes).digest('hex');
await writeFile(where+'/demo.pdf',bytes);
await writeFile(where+'/demo.json',JSON.stringify({items,digest}));
// Keep the two-page baseline byte-for-byte. A separate fixture opens on
// page four with the same twenty synthetic questions, five per page.
const rounds=await PDFDocument.create();
const font=await rounds.embedFont(StandardFonts.Helvetica);
for(let p=1;p<=4;p++){
 const page=rounds.addPage([600,800]);
 page.drawText('SIMULATOR  /  ENGLISH     '+p+' / 4',{x:34,y:765,font,size:13});
 for(let j=0;j<5;j++){
  const item=items[5*(p-1)+j],y=720-j*142;
  const example=item.text.split('\n').map(t=>t.replace(/[①-⑤]/g,c=>String(c.charCodeAt(0)-0x2460+1)+'.'));
  page.drawText(example.join('\n'),{x:38,y,font,size:11,lineHeight:16});
 }
}
const roundBytes=await rounds.save();
await writeFile(where+'/rounds.pdf',roundBytes);
await writeFile(where+'/rounds.json',JSON.stringify({digest:createHash('sha256').update(roundBytes).digest('hex'),
 items:items.map((row,i)=>({...row,regions:[{page:1+Math.floor(i/5),x:0.05,y:(65+142*(i%5))/800,w:0.9,h:132/800}]}))}));
await writeFile(where+'/pencil-frame-map.json','{}');
// Separate from the two-page demo and the recorded-round deletion fixture.
// Coordinates are centres in the displayed 600 x 800 page, measured from the top.
const english=await PDFDocument.create(),englishFont=await english.embedFont(StandardFonts.Helvetica);
const positions=[],questions=[];
for(let p=1;p<=4;p++){
 const page=english.addPage([600,800]);
 const print=(text,x,y,size=10)=>{
  if(x+englishFont.widthOfTextAtSize(text,size)>580)throw Error('English fixture overflow');
  page.drawText(text,{x,y:800-y,size,font:englishFont});
 };
 print('SIMULATOR   /   ENGLISH   /   SYNTHETIC     '+p+' / 4',48,32,13);
 for(let j=0;j<5;j++){
  const n=(p-1)*5+j+1,top=70+j*143,item=items[n-1];
  const [title,body,...choices]=item.text.split('\n');
  if(choices.length!==(n===19?5:4))throw Error('English fixture option count');
  print(title,48,top+4,12);
  print(body,65,top+22);
  positions.push([n,0,p,55,top,14,12,600,800]);
  for(const [index,text] of choices.entries()){
   const x=196,y=top+56+index*16;
   page.drawCircle({x,y:800-y,size:6,borderWidth:.7,borderColor:rgb(.09,.09,.09)});
   print(String(index+1),x-2.5,y+3,9);
   print(text.slice(2),x+13,y+3);
   positions.push([n,index+1,p,x,y,12,12,600,800]);
  }
  questions.push({...item,regions:[{page:p,x:40/600,y:(top-10)/800,w:540/600,h:138/800}]});
 }
}
const englishBytes=await english.save(),englishHash=createHash('sha256').update(englishBytes).digest('hex');
await writeFile(where+'/english.pdf',englishBytes);
await writeFile(where+'/english.json',JSON.stringify({digest:englishHash,items:questions}));
await writeFile(where+'/pencil-map.json',JSON.stringify({[digest]:anchors,[englishHash]:positions}));

// Targets are authored in unrotated PDF coordinates. No original exam or lookup data.
const proof=await PDFDocument.create();
for(const [width,height,angle] of [[728,1031,0],[595.28,841.89,0],[708,1000,0],[729,1032,0],[765,1040,0],[1600,2300,0],[912,640,90],[560,760,180],[936,654,270]]){
 const page=proof.addPage([width+39,height+49]);
 page.setCropBox(16,21,width,height);page.setRotation(degrees(angle));
 for(const [x,y] of [[0.062,0.149],[0.148,0.283],[0.36,0.23],[0.48,0.666],[0.563,0.129],[0.564,0.932],[0.936,0.845],[0.066,0.835]]){
    page.drawCircle({x:16+x*width,y:21+(1-y)*height,size:0.004*width,color:rgb(0,0,0)});
 }
}
await writeFile(where+'/projection.pdf',await proof.save());
