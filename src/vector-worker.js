import {printedNumber} from './printed-number.js';

// A disposable one-page copy is edited in the worker. The input PDF is read-only.
let api, memory, source=0, sourceBytes=0, sourceKey='';
function closeSource(){
  if(source)api.FPDF_CloseDocument(source);
  if(sourceBytes)memory.wasmExports.free(sourceBytes);
  source=sourceBytes=0;sourceKey='';
}
async function open(data){
  if(!api){
    const {init}=await import(/* @vite-ignore */ data.module);
    const response=await fetch(data.wasm);
    if(!response.ok)throw Error('PDF 벡터 모듈을 열지 못했습니다.');
    api=await init({wasmBinary:await response.arrayBuffer()});
    api.PDFiumExt_Init();memory=api.pdfium;
  }
  if(sourceKey===data.key)return;
  closeSource();
  const bytes=new Uint8Array(data.bytes);
  sourceBytes=memory.wasmExports.malloc(bytes.length);memory.HEAPU8.set(bytes,sourceBytes);
  source=api.FPDF_LoadMemDocument(sourceBytes,bytes.length,0);
  if(!source){closeSource();throw Error('벡터 원본을 열지 못했습니다.')}
  sourceKey=data.key;
}
function numberOnPage(page,bounds,number,ptr){
  const text=api.FPDFText_LoadPage(page);
  if(!text)return;
  try{
    const chars=[],count=api.FPDFText_CountChars(text);
    if(count>30000)return;
    for(let i=0;i<count;i++){
      const code=api.FPDFText_GetUnicode(text,i);
      // Glyphs without a Unicode mapping can still be visible. Keep their
      // geometry so a mixed object cannot be mistaken for a bare number.
      const char=code>0&&code<=0x10ffff?String.fromCodePoint(code):'\uFFFD';
      if(!char.trim())continue;
      if(!api.FPDFText_GetCharBox(text,i,ptr,ptr+8,ptr+16,ptr+24))return;
      const [l,r,b,t]=new Float64Array(memory.HEAPU8.buffer,ptr,4);
      if(!api.FPDFText_GetCharOrigin(text,i,ptr,ptr+8))return;
      const base=new Float64Array(memory.HEAPU8.buffer,ptr,2)[1];
      chars.push({char,l,r,b,t,base,object:api.FPDFText_GetTextObject(text,i)});
    }
    return printedNumber(chars,bounds,number);
  }finally{api.FPDFText_ClosePage(text)}
}

function clip(pageNo,[left,bottom,right,top],number,result){
  const doc=api.FPDF_CreateNewDocument(), ptr=memory.wasmExports.malloc(32);
  let page=0,writer=0,buffer=0;
  try{
    if(!api.FPDF_ImportPages(doc,source,String(pageNo),0))return null;
    page=api.FPDF_LoadPage(doc,0);
    if(!page || api.FPDFPage_GetAnnotCount(page)>0)return null;
    let mark;
    if(number){
      try{mark=numberOnPage(page,[left,bottom,right,top],number,ptr)}catch{mark=null}
      if(mark){
        result.marker=mark.box;
        // Removing a mixed text object would also remove the first sentence.
        // Use the physically cropped image path for that case.
        if(!mark.separate)return null;
      }
    }
    let kept=0;
    for(let i=api.FPDFPage_CountObjects(page)-1;i>=0;i--){
      const obj=api.FPDFPage_GetObject(page,i),type=api.FPDFPageObj_GetType(obj);
      // Images, nested forms, shadings and boundary-crossing objects are instead
      // painted into a physically cropped high-resolution tile. No hidden page form.
      if(!api.FPDFPageObj_GetBounds(obj,ptr,ptr+4,ptr+8,ptr+12))return null;
      const vals=new Float32Array(memory.HEAPU8.buffer,ptr,4),[l,b,r,t]=vals;
      if(![l,b,r,t].every(Number.isFinite))return null;
      // PDFium may omit characters from the text stream. Never remove a
      // complete object if it extends beyond the measured marker glyphs.
      if(mark?.objects.has(obj)){
        const box=mark.box;
        if(type!==1||l<box.l-1||b<box.b-1||r>box.r+1||t>box.t+1)return null;
        mark.objects.delete(obj);
      }else if(r>left&&l<right&&t>bottom&&b<top){
        if((type!==1&&type!==2)||l<left||r>right||b<bottom||t>top)return null;
        // Rewriting a stroked font can flatten its CTM into the text matrix
        // without scaling the stroke. Preserve the original painted weight.
        if(type===1&&api.FPDFTextObj_GetTextRenderMode(obj)!==0)return null;
        kept++;
        continue;
      }
      if(!api.FPDFPage_RemoveObject(page,obj))return null;
      api.FPDFPageObj_Destroy(obj);
    }
    if(mark?.objects.size||!kept || !api.FPDFPage_GenerateContent(page))return null;
    writer=api.PDFiumExt_OpenFileWriter();
    if(!api.FPDF_SaveAsCopy(doc,writer,2))return null;
    const size=api.PDFiumExt_GetFileWriterSize(writer);
    if(size<=0)return null;
    buffer=memory.wasmExports.malloc(size);
    api.PDFiumExt_GetFileWriterData(writer,buffer,size);
    return memory.HEAPU8.slice(buffer,buffer+size).buffer;
  }finally{
    if(buffer)memory.wasmExports.free(buffer);
    if(writer)api.PDFiumExt_CloseFileWriter(writer);
    if(page)api.FPDF_ClosePage(page);
    api.FPDF_CloseDocument(doc);memory.wasmExports.free(ptr);
  }
}

// Render the original vector paths in an isolated worker. White background,
// straight RGBA byte order for ImageData. Do not modify the source document.
function raster({page:pageNo,width,height,x,y,w,h}){
  if(![width,height,x,y,w,h].every(Number.isSafeInteger)||Math.min(width,height,w,h)<1||
     width*height>8000000||w*h>16000000||Math.max(w,h)>8192||x<0||y<0||x>=w||y>=h)throw Error('원문 표시 범위 오류');
  const page=api.FPDF_LoadPage(source,pageNo-1);
  if(!page)throw Error('원문을 열 수 없어요.');
  let bitmap;
  try{
    bitmap=api.FPDFBitmap_Create(width,height,1);
    if(!bitmap||api.FPDFBitmap_GetStride(bitmap)!==width*4)throw Error('원문 표시 공간 부족');
    api.FPDFBitmap_FillRect(bitmap,0,0,width,height,0xffffffff);
    api.FPDF_RenderPageBitmap(bitmap,page,-x,-y,w,h,0,16);
    const start=api.FPDFBitmap_GetBuffer(bitmap);
    if(!start)throw Error('원문 그리기 오류');
    return memory.HEAPU8.slice(start,start+width*height*4).buffer;
  }finally{
    if(bitmap)api.FPDFBitmap_Destroy(bitmap);
    api.FPDF_ClosePage(page);
  }
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='open'){await open(data);self.postMessage({ok:true});return}
    const result={ok:true};
    result.bytes=data.type==='raster'?raster(data):clip(data.page,data.bounds,data.number,result);
    self.postMessage(result,result.bytes?[result.bytes]:[]);
  }catch(error){self.postMessage({ok:false,message:error.message})}
};
