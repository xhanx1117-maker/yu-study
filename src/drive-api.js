const origin='https://www.googleapis.com',filesUrl=origin+'/drive/v3/files';
export const driveScope=origin+'/auth/drive.appdata';
export const validClientId=id=>typeof id==='string'&&/^[0-9]+[-.][a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(id);
let script;
export function loadIdentity(){
  if(globalThis.google?.accounts?.oauth2)return Promise.resolve();
  if(!script)script=new Promise((resolve,reject)=>{
    const el=document.createElement('script');el.src='https://accounts.google.com/gsi/client';el.async=true;
    el.onload=resolve;el.onerror=()=>{script=null;el.remove();reject(Error('Google 로그인 화면을 준비하지 못했습니다. 인터넷 연결을 확인하세요.'))};
    document.head.append(el);
  });
  return script;
}
export function requestToken(clientId){
  if(!validClientId(clientId))throw Error('웹 애플리케이션용 공개 클라이언트 ID를 확인하세요.');
  const auth=globalThis.google?.accounts?.oauth2;if(!auth)throw Error('Google 로그인 준비가 끝나면 다시 연결을 누르세요.');
  return new Promise((resolve,reject)=>{
    const client=auth.initTokenClient({client_id:clientId,scope:driveScope,include_granted_scopes:false,
      callback:r=>{
        if(!r.access_token||r.error||!auth.hasGrantedAllScopes(r,driveScope)){reject(Error('앱 전용 Drive 공간에 접근할 수 없습니다.'));return}
        resolve({token:r.access_token,expires:Date.now()+(Number(r.expires_in)-45)*1000});
      },error_callback:()=>reject(Error('Google 계정 연결을 마치지 않았습니다.'))});
    client.requestAccessToken({prompt:'select_account'});
  });
}
async function driveError(response){
  const detail=await response.json().catch(()=>({}));
  const reason=detail.error?.errors?.[0]?.reason;
  if(response.status===401)return Error('Google 연결이 만료되었습니다. 설정에서 계정을 다시 연결하세요.');
  if(reason==='storageQuotaExceeded')return Error('Google Drive 저장 공간이 부족합니다.');
  if(reason==='accessNotConfigured'||reason==='serviceDisabled')return Error('클라이언트를 발급한 Google Cloud 프로젝트에서 Drive API를 사용 설정하세요.');
  return Error('Google Drive 요청 실패 ('+response.status+(reason?' · '+reason:'')+'). 다시 동기화하면 완료된 원본은 건너뜁니다.');
}
const chunkSize=4*1024*1024;
export function driveApi(connection,project,request=fetch){
  const call=(url,opts={})=>{
    const dest=new URL(url);
    if(dest.origin!==origin||dest.username||dest.password)throw Error('Drive 응답의 업로드 주소를 확인할 수 없습니다.');
    if(Date.now()>=connection.expires)throw Error('Google 연결이 만료되었습니다. 설정에서 계정을 다시 연결하세요.');
    return request(dest.href,{...opts,headers:{...opts.headers,Authorization:'Bearer '+connection.token},credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
  };
  async function okay(url,opts){const r=await call(url,opts);if(!r.ok)throw await driveError(r);return r}
  return {
    async identity(){
      const r=await (await okay(origin+'/drive/v3/about?fields=user(permissionId,displayName)')).json();
      if(!r.user?.permissionId)throw Error('동기화할 Google 계정을 확인하지 못했습니다.');return r.user;
    },
    async list(){
      const rows=[];let pageToken='';
      do{
        const query=new URLSearchParams({spaces:'appDataFolder',pageSize:'1000',fields:'nextPageToken,incompleteSearch,files(id,appProperties)',
          q:"trashed = false and appProperties has { key='yuProject' and value='"+project+"' }"});
        if(pageToken)query.set('pageToken',pageToken);
        const result=await (await okay(filesUrl+'?'+query)).json();
        if(result.incompleteSearch)throw Error('Drive 파일 목록 조회가 완료되지 않았습니다. 다시 시도하세요.');
        for(const row of result.files||[]){
          const p=row.appProperties;if(p?.yuProject===project&&['asset','snapshot'].includes(p.kind)&&/^[0-9a-f]{64}$/.test(p.digest))rows.push({id:row.id,kind:p.kind,key:p.digest});
        }
        pageToken=result.nextPageToken||'';
      }while(pageToken);
      return rows;
    },
    async get(id){return (await okay(filesUrl+'/'+encodeURIComponent(id)+'?alt=media')).blob()},
    async put(kind,key,blob){
      const mime=blob.type||'application/octet-stream',metadata={name:'yu-'+kind+'-'+key,parents:['appDataFolder'],appProperties:{yuProject:project,kind,digest:key},mimeType:mime};
      const upload=origin+'/upload/drive/v3/files?fields=id&uploadType=';
      if(blob.size<=5*1024*1024){
        const boundary='yu_'+crypto.randomUUID();
        const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),
          '\r\n--'+boundary+'\r\nContent-Type: '+mime+'\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n']);
        return (await (await okay(upload+'multipart',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json()).id;
      }
      const start=await okay(upload+'resumable',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':mime,'X-Upload-Content-Length':String(blob.size)},body:JSON.stringify(metadata)});
      const url=start.headers.get('Location');if(!url)throw Error('Drive에서 업로드를 시작할 수 없습니다.');
      let offset=0,stalls=0;
      while(offset<blob.size){
        const end=Math.min(offset+chunkSize,blob.size);
        let r;
        try{r=await call(url,{method:'PUT',headers:{'Content-Type':mime,'Content-Range':'bytes '+offset+'-'+(end-1)+'/'+blob.size},body:blob.slice(offset,end)})}
        catch(e){if(++stalls>3)throw e}
        if(!r||r.status===429||r.status>=500){
          await new Promise(resolve=>setTimeout(resolve,500*(1+stalls)));
          r=await call(url,{method:'PUT',headers:{'Content-Range':'bytes */'+blob.size}});
        }
        if(r.ok)return (await r.json()).id;
        if(r.status!==308)throw await driveError(r);
        const range=/^bytes=0-(\d+)$/.exec(r.headers.get('Range')||''),next=range?Number(range[1])+1:0;
        if(next>end||next<offset||next===offset&&++stalls>3)throw Error('Drive 업로드 진행 위치를 확인하지 못했습니다. 다시 시도하세요.');
        if(next>offset)stalls=0;offset=next;
      }
      throw Error('Drive에서 완료 응답을 받지 못했습니다. 다시 동기화하세요.');
    }
  };
}
