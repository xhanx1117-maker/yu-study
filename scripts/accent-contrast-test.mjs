import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {testServer} from './test-server.mjs';
const server=testServer({sourceModules:true});
let browser;
const engine=process.env.YU_TEST_ENGINE==='webkit'?webkit:chromium;
const rgb=s=>s.match(/[\d.]+/g).map(Number).slice(0,3);
const luminance=s=>rgb(s).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root='http://127.0.0.1:'+server.address().port+'/yu-study/';
 browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:process.env.YU_BROWSER}:{})});
 const page=await browser.newPage({colorScheme:'dark',viewport:{width:834,height:1194},hasTouch:true,reducedMotion:'reduce'});
 const styles=()=>page.evaluate(()=>{
   const get=(query)=>{
     const node=document.querySelector(query),s=getComputedStyle(node);
     let target=node,bg=s.backgroundColor;
     while(bg==='rgba(0, 0, 0, 0)'&&target.parentElement){target=target.parentElement;bg=getComputedStyle(target).backgroundColor;}
     return {color:s.color,bg,weight:s.fontWeight,border:s.borderTopWidth};
   };
   return {nav:get('nav [aria-current=page]'),subject:get('#lib-subjects [aria-pressed=true]'),control:get('#bring')};
 });
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,value:true}));
 await page.goto(root);
 await page.locator('[data-menu="1"]').click();await page.locator('.library-start #bring').waitFor();
 assert.equal(await page.locator('.library-years').isVisible(),false);
 await page.locator('[data-menu="0"]').click();
 await page.locator('#home-query').fill('국가직');await page.locator('#home-query').press('Enter');
 await page.locator('#lib-category').waitFor();
 const d=await styles();
 assert.equal(d.nav.color,'rgb(229, 205, 255)');assert.equal(d.subject.color,d.nav.color);
 assert.ok(ratio(d.nav.color,d.nav.bg)>=10);
 assert.ok(ratio(d.control.color,d.control.bg)>=7);
 if(process.env.YU_ACCENT_SCREEN)await page.screenshot({path:process.env.YU_ACCENT_SCREEN});
 await page.locator('[data-menu="4"]').click();await page.locator('#appearance').selectOption('light');
 await page.locator('[data-menu="1"]').click();await page.locator('#lib-category').waitFor();
 const l=await styles();
 assert.equal(l.nav.color,'rgb(97, 70, 155)');
 assert.ok(ratio(l.nav.color,l.nav.bg)>=6);
 for(const k of Object.keys(l)){assert.equal(l[k].weight,d[k].weight);assert.equal(l[k].border,d[k].border);}
 console.log('Dark purple is brighter and shared across library and navigation; light contrast, font and border weights unchanged.');
}finally{await browser?.close();server.close()}
