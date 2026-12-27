let ticket
globalThis.webkit={messageHandlers:{yuPad:{postMessage:async m=>{if(m.action==='open')ticket=m.ticket}}}}
globalThis.yuDevice={platform:'iPad',build:9}
const {nativePaper,nativeTopics,dispatch}=await import('/src/ipad-board.js')
const {openWorkbook}=await import('/src/workbook-board.js')
const {transaction,putMeta}=await import('/src/db.js')
const {initial}=await import('/src/model.js')
const {savePractice}=await import('/src/topic-practice-store.js')
const {pencilSaved}=await import('/src/ink-store.js')
const hash='c'.repeat(64),subject='행정학',file=new Blob(['synthetic'])
const doc={id:'synthetic',title:'synthetic',hash,subject,count:1,detected:{1:{regions:[{page:1,x:.1,y:.1,w:.8,h:.8},{page:2,x:.1,y:.1,w:.8,h:.8}]}}}
const archive={...initial(),documents:[doc]}
const row={doc,number:1,notes:[],parts:[],text:'가상 문항',answer:{answer:'2'},topics:[]}
const item={size:4,answers:[2],title:'synthetic'}
const assert=(v,tag)=>{if(!v)throw Error(tag)}
const ok=(v,tag)=>{assert(v==='ok',tag+' '+v);return v}
const blocked=(v,tag)=>{assert(v.startsWith('!:'),tag+' '+v);return 'blocked'}
async function create(token){
  const d={token,subject,position:0,marks:{0:{choice:1}},refs:[{size:4}]}
  d.revision=await savePractice(d,undefined)
  return d
}
const saved=async(token,n=1)=>(await pencilSaved(token,hash,n)).filter(r=>r.page).map(r=>[r.page,r.strokes[0].points[0]])
async function wrap(open){
  const host=document.createElement('div');document.body.append(host)
  const life=new AbortController(),signal=life.signal
  const valid=()=>host.isConnected&&!signal.aborted
  await open({valid,signal})
  const t=ticket,raw=await dispatch(t,'open')
  assert(!raw.startsWith('!:'),raw)
  const info=JSON.parse(raw),scope=info.scope
  const send=(op,data={})=>dispatch(t,op,{scope,...data})
  const ink=(x,extra={})=>send('ink',{page:1,pencilKit:'YQ==',strokes:[{tool:'black',width:1.7,points:[x,5,x+1,7]}],...extra})
  return {info,send,ink,abort:()=>life.abort(),detach:()=>host.remove(),t}
}
const topic=draft=>wrap(opts=>nativeTopics({...opts,items:[item],draft,archive,title:'fixture',read:async()=>row,
  save(){throw Error('unexpected draft write')},flushed:async()=>{},retryDraft:async()=>{},leave:async()=>{},
  commit:async()=>{await savePractice(draft,draft.revision,true);return {sheet:{topicPicks:{rows:[{choice:1,keys:[2]}]}}}}
}))
const paper=(attemptId='paper',leave=async()=>{})=>wrap(opts=>nativePaper({...opts,doc,file,pdf:{numPages:3},attempt:{id:attemptId,grading:attemptId==='fresh'?undefined:{confirmed:true,wrong:[1],total:1,details:{1:{choice:1}}}},positions:async()=>({pages:new Map(),numbers:new Map(),size:()=>4}),getMinutes:()=>0,newRound:async()=>({id:"fresh"}),isLocked:a=>a.id!=="fresh",leave,title:'mock',page:()=>1,roundName:()=>'round',manual:()=>false}))
const workbook=(leave=()=>{})=>wrap(opts=>openWorkbook({...opts,leave,id:'sheet',attemptId:'completed'}))
const discard=d=>savePractice(d,d.revision,'discard')

export async function local(){
  const out={}
  const sheet={id:'sheet',hash,practiceRunId:'complete',title:'synthetic',refs:[{doc:doc.id,number:1}],inkPaper:{hash,layout:{version:1,pages:3,targets:[],zones:[],sizes:[4]}},attempts:[{id:'completed',revision:'rev',board:true,confirmed:true,wrong:[1],uncertain:[],details:{1:{choice:1}}}]}
  await putMeta('archive',{...archive,sessions:[{id:"paper",doc:doc.id},{id:"fresh",doc:doc.id}],worksheets:[sheet]})
  await transaction(['files'],'readwrite',({files})=>{files.put(file,hash)})
}
const line=(page,x)=>({page,pencilKit:'YQ==',strokes:[{tool:'black',width:1.7,points:[x,5,x+1,7]}]})
const msg=(sequence,...xs)=>({sequence,members:xs.map((_,i)=>i+1),pages:xs.map((x,i)=>x?line(i+1,x):{page:i+1,strokes:[],pencilKit:''})})
const {get}=await import('/src/db.js')
const {revisionKey}=await import('/src/study-store.js')
const {keyOf,eraseRoundInk}=await import('/src/ink-records.js')
const {openInk}=await import('/src/ink-store.js')
const rev=()=>get('meta',revisionKey)
const eq=(a,b,label)=>assert(JSON.stringify(a)===JSON.stringify(b),label+': '+JSON.stringify(a))
async function abandon(p,label,scope=p.info.scope){
  const close={scope,action:'close',discard:true}
  blocked(await p.send('leave',{scope,action:'close'}),label+' normal')
  blocked(await p.send('leave',{...close,scope:'wrong'}),label+' foreign')
  blocked(await dispatch(p.t,'leave',{action:'close',discard:true}),label+' missing scope')
  ok(await p.send('leave',close),label+' confirmed')
  blocked(await p.send('leave',close),label+' retired')
}
async function singleFailure(open,id,retry){
  const calls=[]
  const p=await open(result=>calls.push(result.action??result))
  ok(await p.ink(21),'committed')
  const before=await pencilSaved(id,hash),stamp=await rev()
  const proto=IDBObjectStore.prototype,put=proto.put
  let faults=0
  proto.put=function(v,k){
    if(v?.page===1){faults++;throw Error('single fault')}
    return put.call(this,v,k)
  }
  try{blocked(await p.ink(22),'single failure')}finally{proto.put=put}
  eq(faults,1,'injected')
  blocked(await p.send('leave',{action:'close'}),'pending')
  eq(calls,[],'no callback')
  if(retry){
    ok(await p.send('flush'),'retry single')
    ok(await p.send('leave',{action:'close'}),'normal after retry')
    blocked(await p.send('leave',{action:'close'}),'retired after retry')
    const rows=await pencilSaved(id,hash)
    eq(rows.find(r=>r.page===1).strokes[0].points[0],22,'new ink')
    eq(rows.filter(r=>r.page!==1),before.filter(r=>r.page!==1),'other rows')
  }else{
    await abandon(p,'single')
    eq(await rev(),stamp,'no extra write')
    eq(await pencilSaved(id,hash),before,'committed rows')
  }
  eq(calls,['close'],'one exit')
}
async function wireBoundary(){
  const p=await paper('용량')
  const wire=text=>window.yuStudyPadDispatch(p.t,'inkBatch',text)
  const frame={scope:p.info.scope,...msg(1,70,71)}
  const limit=16*1024*1024
  const n=new TextEncoder().encode(JSON.stringify(frame)).length
  const extra=Math.floor((limit-n)/4)*4
  frame.pages[0].pencilKit='A'.repeat(extra+4)
  const large=JSON.stringify(frame)+' '.repeat(limit-n-extra)
  eq(new TextEncoder().encode(large).length,limit,'bytes')
  const stamp=await rev()
  blocked(await wire(large+' '),'limit+1')
  blocked(await wire('{"scope":'),'truncated')
  eq(await rev(),stamp,'oversize write')
  ok(await p.ink(99),'single after rejection')
  ok(await wire(large),'exact')
  const ack=await rev()
  ok(await wire(large),'exact replay')
  eq(await rev(),ack,'duplicate write')
  ok(await wire(JSON.stringify({scope:p.info.scope,...msg(2,72,73)})),'next group')
  ok(await p.send('leave'),'wire close')
}
export async function test(){
  await local()
  const log=[]
  let p=await paper()
  const send=m=>p.send('inkBatch',m)
  const records=()=>pencilSaved('paper',hash)
  const reader=await openInk('paper',hash)
  reader.set(0,{marks:{1:{choice:1}},count:1});await reader.flush()
  const answer=reader.get(0)
  ok(await p.ink(10),'seed')
  const before=await records(),base=msg(1,11,12,13)
  for(const bad of [{...base,pages:base.pages.slice(1)},{...base,pages:[base.pages[0],...base.pages.slice(0,2)]},
    {...base,sequence:2},{...base,scope:'past'},msg(1,1,2,3,4),{...base,pages:[{...line(1,1),pencilKit:''},...base.pages.slice(1)]},
    {...base,pages:[{...line(1,1),pencilKit:'A'.repeat(16*1024*1024)},...base.pages.slice(1)]}]){
    blocked(await send(bad),'malformed');eq(await records(),before,'invalid rollback')
  }
  log.push('membership, ordering, scope, invalid encoding and size')
  const proto=IDBObjectStore.prototype,put=proto.put
  const revisionBefore=await rev()
  const targets=[]
  for(const i of [1,2,3,4]){

    let hit=0
    proto.put=function(v,k){
      if(v?.page){
        if(targets[v.page])eq(v,targets[v.page],'retry changed target')
        targets[v.page]=structuredClone(v)
      }
      if(++hit===i)throw Error('inject')
      return put.call(this,v,k)
    }
    try{assert((await send(base)).includes('inject'),'fault '+i)}finally{proto.put=put}
    eq(await records(),before,'fault rollback')
    eq(await rev(),revisionBefore,'archive revision rollback')
    blocked(await p.send('flush'),'failed flush')
    blocked(await p.ink(88),'queue frozen')
    blocked(await p.send('fresh'),'failed fresh')
  }
  log.push('four put faults including revision key preserve baseline')
  ok(await send({...base,pages:[...base.pages].reverse()}),'retry')
  eq(await saved('paper',0),[[1,11],[2,12],[3,13]],'mixed')
  eq((await records()).slice(1),targets.slice(1),'all targets pinned')
  const id=await rev()
  ok(await send(base),'replay');eq(await rev(),id,'extra write')
  blocked(await send(msg(1,11,12,18)),'mutated replay')
  ok(await p.ink(33,{page:3}),'cached')
  blocked(await send(base),'late')
  ok(await send(msg(2,10,0,0)),'undo')
  ok(await send(msg(3,11,12,13)),'redo')
  blocked(await send(base),'sequence')
  eq((await records())[0],answer,'answer')
  ok(await p.send('leave'),'close')
  blocked(await send(base),'retired')
  p=await paper()
  eq(p.info.pages.map(r=>r.strokes[0].points[0]),[11,12,13],'reopen')
  log.push('ack, cache, undo redo, answer, reopen')
  ok(await send(base),'new session')
  const live=(await records())[2]
  await putMeta(keyOf(live),{...live,strokes:line(2,96).strokes})
  blocked(await send(base),'same rev modified')
  ok(await p.send('leave'),'exit')
  p=await paper()
  const rival=await openInk('paper',hash)
  rival.set(2,line(2,97));await rival.flush()
  const foreign=await records()
  blocked(await send(base),'foreign');eq(await records(),foreign,'foreign preserved')
  await abandon(p,'exit failed')
  p=await paper()
  eq(p.info.pages.map(r=>r.strokes[0].points[0]),[11,97,13],'failed reopen')
  await transaction(['meta'],'readwrite',({meta})=>eraseRoundInk(meta,{id:'paper',hash}))
  blocked(await send(base),'deleted');eq(await records(),[],'removed')
  await abandon(p,'exit removed')
  log.push('same revision corruption, foreign conflict, discard, deleted')
  const draft=await create('legacy')
  p=await topic(draft)
  ok(await send(msg(1,1,2)),'live topic')
  await discard(draft)
  blocked(await send(msg(2,2,3)),'discard topic')
  eq(await saved('legacy'),[],'discard')
  await abandon(p,'exit topic')
  const graded=await create('complete')
  p=await topic(graded)
  const grade=await p.send('grade',{answers:[1]})
  assert(!grade.startsWith('!:'),'topic grade')
  ok(await send(msg(1,4,5)),'completed topic')
  eq(await saved('complete'),[[1,4],[2,5]],'completed topic')
  ok(await p.send('leave'),'exit graded topic')
  p=await workbook()
  ok(await send(msg(1,7,8)),'completed')
  eq(await saved('completed',0),[[1,7],[2,8]],'workbook')
  log.push('topic active and discarded, workbook completed')
  ok(await p.send('leave'),'workbook close')
  // Switch scopes after an acknowledged group in this ticket.
  const old=await get('meta','archive')
  await putMeta('archive',{...old,sessions:[...old.sessions,{id:'change',doc:doc.id},{id:'용량',doc:doc.id}]})
  p=await paper('change')
  ok(await send(msg(1,81,82)),'before change')
  const fresh=JSON.parse(await p.send('fresh'))
  eq(fresh.scope,'fresh','fresh moved')
  blocked(await send(base),'old scope')
  const freshSend=data=>send({...data,sequence:data.sequence+1,scope:fresh.scope})
  const preceding=p.ink(41,{scope:fresh.scope})
  const next=freshSend(msg(1,42,43))
  ok(await preceding,'preceding single')
  ok(await next,'follow active single')
  eq(await saved('fresh',0),[[1,42],[2,43]],'queued')
  const pending=freshSend(msg(2,51,52))
  blocked(await freshSend(msg(2,51,52)),'concurrent duplicate')
  ok(await pending,'first')
  ok(await freshSend(msg(2,51,52)),'ack retry')
  const state=await pencilSaved('fresh',hash)
  eq(state[0].marks,{},'blank answers')
  eq(state[1].parents.length,2,'ordered')
  const detached=await openInk('fresh',hash)
  detached.set(1,line(1,61));detached.set(1,line(1,62))
  await detached.flush()
  blocked(await freshSend(msg(3,63,64)),'newer')
  eq(await saved('fresh',0),[[1,62],[2,52]],'latest retained')
  log.push('fresh round, in-flight single, duplicate, newer coalesced writer')
  await abandon(p,'newer writer',fresh.scope)
  for(const retry of [false,true]){
    await singleFailure(cb=>paper('change',cb),'change',retry)
    await singleFailure(workbook,'completed',retry)
  }
  log.push('single failure, confirmed discard and retry, one callback per paper and workbook')
  await wireBoundary()
  log.push('UTF-8 wire exact 16 MiB, replay, +1, truncated, subsequent single and batch')
  return log
}

/** Standalone run in a fresh browser context, independent of the batch suite. */
export async function topicGuard(){
  await local()
  const {readPractice}=await import('/src/topic-practice-store.js')
  const d=await create('topic-guard')
  d.marks[0]={choice:3}
  d.pace={v:1,seconds:17,items:{1:{seconds:17,quality:'focus',choice:3,doubt:false}}}
  d.revision=await savePractice(d,d.revision)
  const records=()=>pencilSaved(d.token,hash,1)
  const close={action:'close',discard:true}
  const log=[]
  let previous
  for(const mode of ['normal','retry','discard','draft-error','foreign']){
    let error,checks=0
    const calls=[]
    const p=await wrap(opts=>nativeTopics({...opts,items:[item],draft:d,archive,title:'guard',read:async()=>row,
      save(){throw Error('unexpected draft write')},
      flushed:async()=>{checks++;if(error)throw error},
      retryDraft:async()=>{},leave:async action=>calls.push(action)
    }))
    if(previous){
      blocked(await previous.send('leave',close),'old ticket')
      blocked(await previous.ink(90),'old ink')
    }
    previous=p
    ok(await p.ink(35),'seed topic')
    const proto=IDBObjectStore.prototype,put=proto.put
    if(mode==='foreign'){
      const rival=await openInk(d.token,hash,1)
      rival.set(1,line(1,89));await rival.flush()
      await savePractice({...d,marks:{0:{choice:4}},pace:{...d.pace,seconds:26}},d.revision)
      blocked(await p.ink(41),'foreign conflict')
    }else if(mode!=='normal'){
      proto.put=function(v,k){
        if(v?.page===1)throw Error('topic-ink')
        return put.call(this,v,k)
      }
      try{assert((await p.ink(41)).includes('topic-ink'),'injected')}finally{proto.put=put}
    }
    const before=await records(),draft=await readPractice(subject),stamp=await rev()
    if(mode!=='normal'){
      blocked(await p.send('leave',{action:'close'}),'ordinary exit on failure')
      blocked(await p.send('leave',{...close,scope:'other'}),'other scope')
      blocked(await dispatch(p.t,'leave',close),'missing scope')
      blocked(await p.send('leave',{...close,action:'grade'}),'other action')
      blocked(await p.send('leave',{...close,discard:1}),'not boolean')
      eq(calls,[],'premature callback')
    }
    if(mode==='retry')ok(await p.send('flush'),'retry')
    if(mode==='draft-error')error=Error('draft-only')
    const n=checks
    const result=await p.send('leave',mode==='normal'||mode==='retry'?{action:'close'}:close)
    eq(checks,n+1,'draft checked once')
    if(error)eq(result,'!:draft-only','draft error surfaced')
    else ok(result,mode)
    blocked(await p.send('leave',close),'retired')
    eq(calls,['close'],'one callback')
    eq(await readPractice(subject),draft,'answers and time')
    if(mode==='retry')eq(await saved(d.token),[[1,41]],'retried ink')
    else{
      eq(await records(),before,'committed ink')
      eq(await rev(),stamp,'no side effects')
    }
    log.push(mode)
  }
  return log
}

// Native snapshots are opaque stand-ins here. The simulator exercises PencilKit.
export async function twoPageInk(){
  await local()
  const log=[]
  let p=await paper('fresh')
  const rows=()=>pencilSaved('fresh',hash)
  const wire=(sequence,pages)=>dispatch(p.t,'inkBatch',JSON.stringify({scope:p.info.scope,sequence,members:[1,2],pages}))
  const pair=msg(1,4250,4260).pages
  pair[0].strokes[0].points=[4250,9840,4800,9620,5430,9370]
  pair[1].strokes[0].points=[4260,180,4910,390,5440,570]
  pair[1].pencilKit='Yg=='
  const blank=msg(1,0,0).pages
  const mixed=[blank[0],{...pair[1],pencilKit:'Y2Q=',inkStack:[[0,4,-1],[1,4,1]],
    strokes:[{tool:'yellow',width:12,points:[50,135,205,135]},...pair[1].strokes]}]
  ok(await p.send('mark',{n:1,mark:{choice:3}}),'answer')
  const answer=(await rows())[0]
  const verify=async(expected,depth)=>{
    const all=await rows()
    eq(all.length,3,'exact page set')
    eq(all[0],answer,'answer unchanged')
    for(const page of expected){
      const stored=all[page.page]
      eq(stored.page,page.page,'page')
      eq(stored.parents.length,depth,'revision depth')
      eq(stored.strokes,page.strokes,'points')
      eq(stored.pencilKit??'',page.pencilKit,'native')
      eq(stored.inkStack,page.inkStack,'stack')
      eq(stored.projection,2,'projection')
    }
  }
  const reopen=async expected=>{
    const old=p
    ok(await old.send('leave',{action:'close'}),'close')
    p=await paper('fresh')
    blocked(await old.ink(13),'late ink')
    eq(p.info.marks[1].choice,3,'answer after reopen')
    eq(p.info.pages.map(x=>[x.page,x.strokes,x.pencilKit,x.inkStack]),
       expected.filter(x=>x.strokes.length).map(x=>[x.page,x.strokes,x.pencilKit,x.inkStack]),'reopened')
  }
  const first=p.send('ink',pair[0]),second=p.send('ink',pair[1])
  const clear=wire(1,blank)
  ok(await first,'single 1');ok(await second,'single 2');ok(await clear,'menu delete')
  await verify(blank,1)
  ok(await wire(2,pair),'undo');await verify(pair,2)
  ok(await wire(3,blank),'redo');await verify(blank,3)
  ok(await wire(4,pair),'restore');await verify(pair,4)
  await reopen(pair)
  log.push('pending 1+1 then 0+0, undo redo undo, reopen, choice 3')
  const before=await rows()
  for(const bad of [[blank[0],{...pair[1],pencilKit:''}],[{...blank[0],inkStack:[[0,4,1]]},blank[1]],
                    [pair[0],{...blank[1],pencilKit:'YQ=='}]]){
    blocked(await wire(1,bad),'bad projection')
    eq(await rows(),before,'failed pair')
  }
  const proto=IDBObjectStore.prototype,put=proto.put
  proto.put=function(v,k){
    if(v?.page===2)throw Error('pair write failed')
    return put.call(this,v,k)
  }
  try{assert((await wire(1,mixed)).includes('pair write failed'),'fault')}finally{proto.put=put}
  eq(await rows(),before,'second put rollback')
  blocked(await wire(1,blank),'changed retry')
  ok(await wire(1,mixed),'retry');await verify(mixed,5)
  ok(await wire(1,mixed),'replay');await verify(mixed,5)
  await reopen(mixed)
  log.push('invalid native/portable combinations, rollback, retry, replay, reopen 0+2 with layers')
  for(const [i,state] of [[pair[0],blank[1]],[blank[0],pair[1]],blank].entries()){
    ok(await wire(i+1,state),'mixed direction')
    await verify(state,i+6)
  }
  await reopen(blank)
  ok(await p.ink(88),'single after empty reopen')
  const after=await rows()
  eq(after[1].strokes[0].points[0],88,'single saved')
  eq(after[2].strokes,[],'blank neighbor')
  ok(await p.send('leave'),'close')
  log.push('1+0, 0+1, 0+0, reopen blank and write one page')
  return log
}

// A restored native drawing with no display lines must never become a blank
// canvas write. The base64 markers here exercise JS, not PencilKit decoding.
export async function legacyGuard(){
  await local()
  const {checkPencilBackup,restorePencil,snapshotPencil,packPencil}=await import('/src/ink-records.js')
  const owned=await get('meta','archive')
  const row={attempt:'fresh',hash,number:0,page:2,strokes:[],pencilKit:'Yg==',inkStack:[[0,7,1]],
    revision:'seed',parents:[],projection:2,updated:'2026-01-01T00:00:00Z'}
  const backup={rows:[{...row,...line(1,12)},row,{...row,page:3,pencilKit:'',inkStack:undefined}],drafts:[],resets:[]}
  checkPencilBackup(backup)
  await transaction(['meta'],'readwrite',({meta},read)=>restorePencil(meta,read,owned,backup,true))
  const all=()=>pencilSaved('fresh',hash)
  const before=await all(),stamp=await rev(),log=[]
  const protectedPage=async result=>{
    const message=await result
    blocked(message,'protected')
    assert(message.includes('2쪽')&&message.includes('원본')&&message.includes('표시할 선'),message)
  }
  let p=await paper('fresh')
  eq(p.info.pages.map(r=>r.page),[1],'visible ink')
  const write=()=>p.ink(42,{page:2})
  await protectedPage(write())
  await protectedPage(write())
  await protectedPage(p.ink(42,{page:2,pencilKit:''}))
  await protectedPage(p.send('ink',{page:2,strokes:[],pencilKit:''}))
  const wire=data=>dispatch(p.t,'inkBatch',JSON.stringify({scope:p.info.scope,...data}))
  for(const x of [21,21,0])await protectedPage(wire(msg(1,17,x)))
  eq(await all(),before,'no answer initialization or partial edits')
  eq(await rev(),stamp,'no revision on rejection')
  log.push('backup restore, single, portable, clear, batch, retry and unchanged page zero')
  ok(await p.send('mark',{n:1,mark:{choice:3}}),'answer')
  ok(await p.ink(31,{page:3}),'blank page')
  const pair={sequence:1,members:[1,3],pages:[line(1,18),line(3,39)]}
  ok(await wire(pair),'unaffected pair')
  const ack=await rev()
  ok(await wire(pair),'valid replay')
  eq(await rev(),ack,'replay revision')
  ok(await p.send('leave'),'close')
  p=await paper('fresh')
  eq(p.info.pages.map(r=>r.page),[1,3],'visible pages after reopen')
  eq(p.info.marks[1].choice,3,'answer retained')
  await protectedPage(write())
  const proto=IDBObjectStore.prototype,put=proto.put
  proto.put=function(v,k){
    if(v?.page===1)throw Error('temporary fault')
    return put.call(this,v,k)
  }
  try{assert((await p.ink(62)).includes('temporary fault'),'inject')}finally{proto.put=put}
  await protectedPage(write())
  await protectedPage(wire(msg(1,17,18)))
  blocked(await p.send('leave',{action:'close'}),'fault still pending')
  ok(await p.send('flush'),'retry valid page')
  eq((await all())[1].strokes,line(1,62).strokes,'valid retry landed')
  ok(await p.send('leave'),'close after recovery')
  const snapshot={}
  await transaction(['meta'],'readonly',({meta},read)=>snapshotPencil(meta,read,snapshot))
  const repacked=packPencil(owned,snapshot.pencil)
  checkPencilBackup(repacked)
  eq(repacked.rows.find(r=>r.page===2),row,'preserve every field on export')
  log.push('valid pair, replay, answer, blank page, reopen, independent retry and export')
  await legacyWeb(row)
  log.push('web pen, answer tap, undo, mixed clear and normal pen')
  const store=await openInk('fresh',hash)
  const expectThrow=(fn,tag)=>{
    let caught=false
    try{fn()}catch{caught=true}
    assert(caught,tag)
  }
  expectThrow(()=>store.set(2,{strokes:[]}), 'direct clear')
  expectThrow(()=>store.set(3,{strokes:[],pencilKit:'YQ=='}),'no new native-only row')
  expectThrow(()=>store.planBatch([line(1,20),line(2,21)]),'direct batch')
  const sameRevision={...row,page:1,revision:store.get(1).revision}
  delete sameRevision.projection
  delete sameRevision.inkStack
  const plan=store.planBatch([line(1,32),line(3,42)])
  const replacement={...repacked,rows:[sameRevision,...repacked.rows.filter(r=>r.page!==1)]}
  checkPencilBackup(replacement)
  await transaction(['meta'],'readwrite',({meta},read)=>restorePencil(meta,read,owned,replacement,false))
  const snapshotBefore=await all()
  eq(snapshotBefore.find(r=>r.page===1),sameRevision,'old untagged row restored')
  for(const attempt of [()=>store.commitBatch(plan,()=>true),()=>{store.set(1,line(1,52));return store.flush()},()=>store.retry()]){
    let failed=false
    try{await attempt()}catch{failed=true}
    assert(failed,'same revision replacement')
    eq(await all(),snapshotBefore,'same revision intact')
  }
  log.push('store guards, live same-revision replacement and retry')
  return log
}

async function legacyWeb(row){
  const {inkWorkspace}=await import('/src/ink-workspace.js')
  const life=new AbortController(),store=await openInk(row.attempt,hash)
  const host=document.createElement('section')
  host.innerHTML='<div id="notice"></div><div><article><div></div><div></div></article></div>'
  document.body.append(host)
  const view=host.lastElementChild,content=view.firstElementChild,notice=host.firstElementChild
  const pen=name=>host.querySelector('[data-pen="'+name+'"]')
  let choice,edits=0
  const workspace=inkWorkspace(view,content,life.signal,{store,hit:p=>choice=p.choice,
    marks:()=>({}),graded:()=>false,locked:()=>false,edited:()=>edits++})
  const tiles=[1,2].map((page,i)=>({page,fullAspect:1.414,host:content.children[i],
    targets:[{n:1,choice:2,x:.5,y:.5,w:.05,h:.05}]}))
  workspace.show(tiles)
  const draw=(i,tap=false)=>{
    const svg=tiles[i].host.querySelector('svg'),r=svg.getBoundingClientRect()
    const point={pointerId:1,pointerType:'pen',clientX:r.x+r.width/2,clientY:r.y+r.height/2}
    svg.dispatchEvent(new PointerEvent('pointerdown',point))
    svg.dispatchEvent(new PointerEvent('pointerup',{...point,clientX:point.clientX+(tap?0:32)}))
  }
  draw(1)
  assert(notice.textContent.includes('2쪽')&&pen('undo').disabled,'web warning, no undo')
  draw(1,true)
  eq(choice,2,'answer tap')
  const before=store.get(1)
  pen('wipe').click()
  assert(!edits&&pen('undo').disabled&&store.get(1)===before,'mixed clear rejected')
  draw(0)
  await store.flush()
  assert(edits===1&&store.get(1).strokes.length===before.strokes.length+1,'normal pen')
  eq(await get('meta',keyOf(row)),row,'legacy original')
  life.abort();host.remove()
}

// Legacy vectors have an empty native field. Deleting the last stroke empties both.
export async function singleGuard(){
  await local()
  const log=[]
  let p=await paper('fresh')
  const rows=()=>pencilSaved('fresh',hash)
  const bad=()=>p.send('ink',{page:1,strokes:[],pencilKit:'YQ=='})
  async function unchanged(label){
    const before=await rows(),stamp=await rev()
    blocked(await bad(),label)
    eq(await rows(),before,label+' rows')
    eq(await rev(),stamp,label+' revision')
  }
  await unchanged('no page zero or ink created')
  ok(await p.send('mark',{n:1,mark:{choice:3}}),'mark')
  const answer=(await rows())[0]
  ok(await p.ink(31),'normal')
  ok(await p.ink(32,{page:2}),'neighbor')
  await unchanged('native only')
  ok(await p.send('leave'),'close valid baseline')
  p=await paper('fresh')
  eq(p.info.pages.map(r=>r.strokes[0].points[0]),[31,32],'both reopened')
  log.push('no phantom write, rejected native-only payload preserves both pages')
  ok(await p.ink(33,{pencilKit:''}),'portable only')
  await unchanged('keep portable')
  ok(await p.send('leave'),'close portable')
  p=await paper('fresh')
  eq(p.info.pages[0].strokes,line(1,33).strokes,'reopened portable')
  assert(!p.info.pages[0].pencilKit,'no invented native')
  ok(await p.send('ink',{page:1,strokes:[],pencilKit:''}),'intentional blank')
  ok(await p.send('leave'),'close empty')
  p=await paper('fresh')
  eq(p.info.pages.map(r=>r.page),[2],'blank stayed blank')
  log.push('portable-only and empty pair still accepted and reopened')
  const proto=IDBObjectStore.prototype,put=proto.put
  proto.put=function(v,k){
    if(v?.page===1)throw Error('single write fault')
    return put.call(this,v,k)
  }
  try{assert((await p.ink(34)).includes('single write fault'),'injected failure')}finally{proto.put=put}
  await unchanged('bad payload cannot retry prior failure')
  blocked(await p.send('leave',{action:'close'}),'still failed')
  ok(await p.send('flush'),'explicit retry')
  eq(await saved('fresh',0),[[1,34],[2,32]],'retry saved intended page')
  eq((await rows())[0],answer,'answer untouched')
  ok(await p.send('leave'),'close recovered')
  log.push('no implicit retry, failed close blocked, explicit retry keeps answer')
  return log
}
