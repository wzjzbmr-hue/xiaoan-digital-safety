(() => {
  'use strict';
  const form=document.querySelector('form'),user=form.elements.username,password=form.elements.password,submit=form.querySelector('[type=submit]'),toggle=form.querySelector('[data-password-toggle]'),notice=document.querySelector('[data-form-notice]');
  const original=submit.innerHTML;let busy=false;
  function destination(){
    const value=new URLSearchParams(location.search).get('next');
    try{const url=new URL(value||'/app/',location.origin);if(url.origin===location.origin&&url.pathname==='/app/')return url.pathname+url.search+url.hash;}catch{}
    return '/app/';
  }
  function pending(value){busy=value;form.setAttribute('aria-busy',String(value));for(const el of [user,password,submit,toggle])el.disabled=value;submit.innerHTML=value?'<span class="spinner" aria-hidden="true"></span><span>正在登录…</span>':original;}
  function clear(){notice.textContent='';for(const field of [user,password]){field.removeAttribute('aria-invalid');document.getElementById(field.getAttribute('aria-describedby')).textContent='';}}
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;clear();let first;
    for(const[field,message]of [[user,'请输入账号。'],[password,'请输入密码。']])if(!field.value.trim()){field.setAttribute('aria-invalid','true');document.getElementById(field.getAttribute('aria-describedby')).textContent=message;first??=field;}
    if(first){first.focus();return;}pending(true);
    try{
      const response=await fetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user.value.trim(),password:password.value}),signal:AbortSignal.timeout(15000)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error?.userMessage||'暂时无法登录，请重试。');
      if(!result.authenticated)throw Error('暂时无法登录，请重试。');
      password.value='';location.replace(destination());
    }catch(error){notice.dataset.kind='error';notice.textContent=error.name==='TypeError'||error.name==='TimeoutError'?'暂时无法连接服务，请重试。':error.message;pending(false);password.focus();}
  });
  toggle.addEventListener('click',()=>{const show=password.type==='password';password.type=show?'text':'password';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'隐藏密码':'显示密码');});
  for(const field of [user,password])field.addEventListener('input',clear);
  // Also handles returning with a remembered device after browser/server restart.
  fetch('/api/auth/session',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)})
    .then(response=>response.ok?response.json():null).then(value=>{if(value?.authenticated&&!busy)location.replace(destination());}).catch(()=>{});
})();
