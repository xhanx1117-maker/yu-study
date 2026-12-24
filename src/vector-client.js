export function vectorCrops(signal){
  let worker,key,disabled=false,pending;
  function close(){
    worker?.terminate();worker=undefined;
    if(pending){pending.reject(new DOMException('출력 취소','AbortError'));pending=null}
    signal.removeEventListener('abort',close);
  }
  signal.addEventListener('abort',close,{once:true});
  function send(data,transfer=[]){
    return new Promise((resolve,reject)=>{pending={resolve,reject};worker.postMessage(data,transfer)});
  }
  async function render(hash,blob,request){
    signal.throwIfAborted();
    if(disabled)return null;
    try{
      if(!worker){
        worker=new Worker(new URL('./vector-worker.js',import.meta.url),{type:'module'});
        worker.onmessage=({data})=>{const current=pending;pending=null;if(data.ok)current?.resolve(data);else current?.reject(Error(data.message))};
        worker.onerror=e=>{pending?.reject(Error(e.message));pending=null};
      }
      if(key!==hash){
        const bytes=blob instanceof Uint8Array?blob.slice().buffer:await blob.arrayBuffer();signal.throwIfAborted();
        const base=new URL('vendor/',document.baseURI);
        await send({type:'open',key:hash,bytes,module:new URL('pdfium.js',base).href,wasm:new URL('pdfium.wasm',base).href},[bytes]);key=hash;
      }
      return await send(request);
    }catch(error){
      signal.throwIfAborted();
      disabled=true;close();return null;
    }
  }
  return {close,
    clip:(hash,blob,page,bounds,number)=>render(hash,blob,{type:'crop',page,bounds,number}),
    raster:(hash,data,draw)=>render(hash,data,{type:'raster',...draw})
  };
}

// This outline-only page can terminate a WebKit process during PDF.js
// operator decoding. Use the existing print worker for this exact file.
export async function renderOutline(pdf,page,canvas,view,r,signal){
  const data=await pdf.getData();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!=='d9efd1d18038f5499cad35ecddd1dbfa4836c0a5c252f2659c3d1cf126ae1d24')return false;
  signal?.throwIfAborted();
  const life=signal||new AbortController().signal,worker=vectorCrops(life);
  const {width,height}=canvas;
  try{
    const draw={page,width,height,x:Math.round(r.x*view.width),y:Math.round(r.y*view.height),
      w:Math.ceil(view.width),h:Math.ceil(view.height)};
    const result=await worker.raster(hash,data,draw);
    life.throwIfAborted();
    if(!result)throw Error('원문을 그리지 못했어요.');
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(result.bytes),width,height),0,0);
    return true;
  }finally{worker.close()}
}
