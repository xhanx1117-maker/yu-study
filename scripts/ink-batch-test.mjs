const {chromium,webkit}=await import(process.env.BATCH_PLAYWRIGHT||'playwright')
import fs from 'node:fs'
const wk=process.argv[2]==='webkit'
const browser=await (wk?webkit:chromium).launchPersistentContext('',{serviceWorkers:'block',headless:true,executablePath:process.env.BATCH_BROWSER})
try{
  const origin='https://ink-batch.test'
  await browser.route('**/*',route=>{
    const {origin:host,pathname:path}=new URL(route.request().url())
    if(host!==origin)return route.abort()
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>isolated</title>'})
    if(path==='/pencil-map.json')return route.fulfill({json:{['c'.repeat(64)]:[1,2,3,4].map(c=>[1,c,1,25,20+c*10,2,2,100,100])}})
    if(path==='/pencil-frame-map.json')return route.fulfill({json:{}})
    const file=path==='/cases.js'?'ink-batch-fixture.mjs':/^\/src\/[\w-]+\.js$/.test(path)?'..'+path:null
    if(!file)return route.abort()
    return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(new URL(file,import.meta.url))})
  })
  async function tab(){
    const p=await browser.newPage()
    await p.goto(origin)
    await p.evaluate(async()=>{window.api=await import('/cases.js')})
    return p
  }
  const page=await tab()
  const results=await page.evaluate(suite=>suite==='legacy-guard'?api.legacyGuard():suite==='single-guard'?api.singleGuard():suite==='two-page'?api.twoPageInk():suite==='topic-guard'?api.topicGuard():api.test(),process.argv[3])
  console.log(JSON.stringify({engine:browser.browser()?.version(),results},null,2))
}finally{await browser.close()}
