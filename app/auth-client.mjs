let leaving=false;
export function loginLocation(){return '/login/?next='+encodeURIComponent('/app/'+location.search+location.hash);}
export function requireAuthentication(response){
  if(response.status===401&&!leaving){leaving=true;window.dispatchEvent(new Event('xiaoan-auth-required'));location.replace(loginLocation());}
  return response;
}
export async function logout(){
  // Stop media before invalidating the cookie needed to release its permit.
  window.dispatchEvent(new Event('xiaoan-auth-required'));
  const response=await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
  if(!response.ok)throw Error('退出未完成，请重试。');
  const channel=new BroadcastChannel('xiaoan-auth');channel.postMessage('logout');channel.close();
  location.replace('/login/');
}
export function watchAuthentication(){
  const channel=new BroadcastChannel('xiaoan-auth');let timer;
  channel.onmessage=event=>{if(event.data==='logout'){window.dispatchEvent(new Event('xiaoan-auth-required'));location.replace('/login/');}};
  async function refresh(){
    clearTimeout(timer);
    try{const response=await fetch('/api/auth/session',{credentials:'same-origin',cache:'no-store'});if(response.status===404)return;
      if(!response.ok)throw Error();const value=await response.json();
      if(!value.authenticated){requireAuthentication({status:401});return;}
      timer=setTimeout(refresh,Math.max(1000,value.expiresAt-Date.now()-5000));
    }catch{timer=setTimeout(refresh,30000);}
  }
  window.addEventListener('pageshow',refresh);window.addEventListener('pagehide',()=>clearTimeout(timer));void refresh();
}
