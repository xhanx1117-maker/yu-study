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
   const get=(query,layer)=>{
     const node=document.querySelector(query),s=getComputedStyle(node);
     let target=node,bg=layer?getComputedStyle(document.querySelector(layer[0]),layer[1]).backgroundColor:s.backgroundColor;
     while(bg==='rgba(0, 0, 0, 0)'&&target.parentElement){target=target.parentElement;bg=getComputedStyle(target).backgroundColor;}
     return {color:s.color,bg,weight:s.fontWeight,border:s.borderTopWidth};
   };
   return {nav:get('nav [aria-current=page]',['nav','::before']),subject:get('#lib-subjects [aria-pressed=true]'),
     control:get('#bring',['#bring','::after']),body:get('body'),query:get('#query'),inactive:get('nav button:not([aria-current])')};
 });
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{configurable:true,value:true}));
 await page.goto(root);
 await page.locator('[data-menu="1"]').click();await page.locator('.library-start #bring').waitFor();
 assert.equal(await page.locator('.library-years').isVisible(),false);
 await page.locator('[data-menu="0"]').click();
 await page.locator('#home-query').fill('국가직');await page.locator('#home-query').press('Enter');
 await page.locator('#lib-category').waitFor();
 const verify=async(dark)=>{
   const values=await styles();
   assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),dark?'#090909':'#f5f5f5');
   for(const [key,{color,bg}] of Object.entries(values)){
     for(const c of [color,bg]){
       assert.match(c,/^rgb\(/,key+' has a visible, opaque surface');
       assert.equal(new Set(rgb(c)).size,1,key+' should be neutral, found '+c);
     }
     const min=key==='inactive'?4.5:key==='nav'?(dark?10:6):7;
     assert.ok(ratio(color,bg)>=min,key+' contrast '+ratio(color,bg));
     assert.equal(luminance(color)>luminance(bg),dark,key+' polarity');
   }
   assert.equal(values.subject.color,values.nav.color);
   assert.notEqual(values.nav.bg,values.inactive.bg);
   assert.notEqual(values.nav.weight,values.inactive.weight);
   return values;
 };
 const d=await verify(true);
 if(process.env.YU_ACCENT_SCREEN)await page.screenshot({path:process.env.YU_ACCENT_SCREEN});
 const choose=async mode=>{
   await page.locator('[data-menu="4"]').click();
   await page.getByRole('group',{name:'화면 모드'}).waitFor();
   await page.locator('#appearance input[value="'+mode+'"]').check();
   assert.equal(await page.locator('#appearance :checked').count(),1);
   assert.equal(await page.evaluate(()=>localStorage.getItem('yu-study:appearance')),mode);
   await page.locator('[data-menu="1"]').click();await page.locator('#lib-category').waitFor();
 };
 await choose('light');
 const l=await verify(false);
 for(const k of Object.keys(l)){assert.equal(l[k].weight,d[k].weight);assert.equal(l[k].border,d[k].border);}
 await choose('system');
 await verify(true);
 await page.emulateMedia({colorScheme:'light'});
 await page.waitForFunction(()=>document.querySelector('meta[name=theme-color]').content==='#f5f5f5');
 await verify(false);
 await choose('dark');
 await page.reload();
 await page.locator('[data-menu="4"]').click();
 assert.ok(await page.getByRole('radio',{name:'다크'}).isChecked());
 // The empty library hides filters on a fresh load until the first search.
 await page.locator('[data-menu="0"]').click();
 await page.locator('#home-query').fill('국가직');await page.locator('#home-query').press('Enter');
 await page.locator('#lib-category').waitFor();
 await verify(true);
 console.log('PASS neutral library and active tab, contrast, light/dark persistence and live system changes.');
}finally{await browser?.close();server.close()}
