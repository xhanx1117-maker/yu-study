import {batchWorker,openPdf} from './pdf.js';

// Only a switch inside the reader keeps this session alive. Never put an open
// PDF, a worker or a canvas into navigation history or the saved archive.
export function readerSession(){
  let worker,users=0,retired=false,previous;
  function releaseWorker(){
    if(!retired||users||!worker)return;
    worker.then(w=>w.destroy(),()=>{});
    worker=null;
  }
  function clearFrame(){
    if(previous)previous.width=previous.height=1;
    previous=null;
  }
  return {
    retire(){retired=true;clearFrame();releaseWorker()},
    // Leave the old page in its inert reader until the new page is ready.
    leaveFrame(canvas){
      clearFrame();
      if(retired||document.hidden)canvas.width=canvas.height=1;
      else previous=canvas;
    },
    clearFrame,
    async open(file,signal,reuse){
      signal?.throwIfAborted();
      let pdf,closing;
      users++;
      const release=()=>{users--;releaseWorker()};
      try{
        const engine=reuse?await (worker??=batchWorker()):undefined;
        pdf=await openPdf(file,engine,signal);
      }catch(error){release();throw error}
      const close=()=>{
        signal?.removeEventListener('abort',close);
        return closing??=pdf.destroy().catch(()=>{}).finally(release);
      };
      if(signal?.aborted){await close();signal.throwIfAborted()}
      signal?.addEventListener('abort',close,{once:true});
      return {pdf,close};
    }
  };
}
