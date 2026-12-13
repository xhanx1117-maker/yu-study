// This function is embedded in the generated worker. Keep it independent of imports.
export async function installShell(cacheName,files,indexURL,marker,repair=false){
  async function retry(request){
    for(let attempt=0;;attempt++){
      try{return await request()}catch(error){
        if(attempt===2)throw error;
        await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
      }
    }
  }
  let missing=files;
  if(repair){
    const saved=await caches.open(cacheName);
    const present=new Set((await saved.keys()).map(r=>r.url));
    missing=files.filter(url=>!present.has(url));
    if(!missing.length)return;
  }
  // Even a partial repair must belong to this build. A newer release may
  // already be on the server while the current page is still in use.
  const shell=await retry(async()=>{
    const response=await fetch(indexURL,{cache:'reload'});
    if(!response.ok||!(await response.clone().text()).includes(marker))throw Error('Index does not belong to this release');
    return response;
  });
  const store=await caches.open(cacheName),assets=missing.filter(url=>url!==indexURL);
  try{
    for(let start=0;start<assets.length;start+=12){
      const chunk=assets.slice(start,start+12).map(url=>new Request(url,{cache:'reload'}));
      await retry(()=>store.addAll(chunk));
    }
    if(missing.includes(indexURL))await store.put(indexURL,shell);
    // A resolved addAll() is not proof that earlier batches are still present.
    // Check the published cache, not just our handle to a possibly evicted store.
    const stored=await caches.open(cacheName);
    const urls=new Set((await stored.keys()).map(request=>request.url));
    if(files.some(url=>!urls.has(url)))throw Error('Incomplete offline release');
  }catch(error){
    // A failed repair must not discard the active app's surviving files.
    if(!repair)await caches.delete(cacheName);
    throw error;
  }
}
