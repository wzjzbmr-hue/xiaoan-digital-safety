(() => {
  'use strict';
  const form=document.querySelector('form'),user=form.querySelector('[name=username]'),password=form.querySelector('[name=password]'),submit=form.querySelector('[type=submit]'),toggle=form.querySelector('[data-password-toggle]'),notice=document.querySelector('[data-form-notice]'),statePicker=document.querySelector('[data-state-picker]');
  let timer=null,state='default';
  const originalButton=submit.innerHTML;
  function setState(next){
    clearTimeout(timer);state=next;document.body.dataset.formState=next;statePicker.value=next;
    form.setAttribute('aria-busy',String(next==='pending'));
    for(const input of [user,password]){input.disabled=next==='pending';input.removeAttribute('aria-invalid');}
    toggle.disabled=next==='pending';submit.disabled=next==='pending';
    submit.innerHTML=next==='pending'?'<span class="spinner" aria-hidden="true"></span><span>正在登录…</span>':originalButton;
    for(const el of form.querySelectorAll('.field-error'))el.textContent='';
    notice.dataset.kind='error';notice.textContent=next==='invalid'?'账号或密码不正确，请重新输入。':next==='offline'?'暂时无法连接服务，请稍后重试。':'';
    if(next==='invalid'){user.setAttribute('aria-invalid','true');password.setAttribute('aria-invalid','true');}
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();if(state==='pending')return;
    setState('default');
    let focus=null;
    for(const [field,text]of [[user,'请输入账号。'],[password,'请输入密码。']])if(!field.value.trim()){
      field.setAttribute('aria-invalid','true');document.getElementById(field.getAttribute('aria-describedby')).textContent=text;focus??=field;
    }
    if(focus){focus.focus();return;}
    setState('pending');
    timer=setTimeout(()=>{setState('default');notice.dataset.kind='info';notice.textContent='这是交互预览，未发送登录请求。';submit.focus();},900);
  });
  toggle.addEventListener('click',()=>{const show=password.type==='password';password.type=show?'text':'password';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'隐藏密码':'显示密码');});
  for(const input of [user,password])input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');document.getElementById(input.getAttribute('aria-describedby')).textContent='';if(state==='invalid'||state==='offline')setState('default');});
  statePicker.addEventListener('change',()=>setState(statePicker.value));
  form.addEventListener('reset',()=>setState('default'));
  form.querySelectorAll('[disabled]').forEach(el=>el.disabled=false);
  const video=document.querySelector('video'),motionButton=document.querySelector('[data-motion-toggle]'),motionText=motionButton.querySelector('span'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let userPaused=false,visible=true,loaded=false,epoch=0;
  function pause(){epoch++;video.pause();}
  function synchronize(){
    const canPlay=!userPaused&&!reduced.matches&&!document.hidden&&visible;
    motionButton.setAttribute('aria-pressed',String(userPaused||reduced.matches));
    motionButton.disabled=reduced.matches;
    motionText.textContent=reduced.matches?'静态展示':userPaused?'播放动画':'暂停动画';
    if(!canPlay){pause();return;}
    if(!loaded){video.src=video.dataset.src;loaded=true;}
    const token=++epoch;
    video.play().then(()=>{if(token!==epoch||document.hidden||userPaused||reduced.matches)video.pause();}).catch(()=>{video.dataset.playing='false';});
  }
  video.addEventListener('playing',()=>{video.dataset.playing='true';});
  video.addEventListener('error',()=>{video.dataset.playing='false';});
  motionButton.addEventListener('click',()=>{if(reduced.matches)return;userPaused=!userPaused;synchronize();});
  document.addEventListener('visibilitychange',synchronize);
  reduced.addEventListener('change',synchronize);
  new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;synchronize();},{threshold:.05}).observe(video);
  window.addEventListener('pagehide',()=>{clearTimeout(timer);pause();});
  const params=new URLSearchParams(location.search);
  if(params.get('immersive')==='1'){
    document.body.dataset.immersive='true';
    const back=document.createElement('a');back.href=location.pathname;back.className='review-return';back.textContent='返回方案评审';document.body.append(back);
  }
  if(params.has('state')&&['default','pending','invalid','offline'].includes(params.get('state')))setState(params.get('state'));
  window.LoginReview={snapshot:()=>({variant:document.body.dataset.variant,state,videoLoaded:loaded,paused:video.paused,reduced:reduced.matches,requestCount:0})};
  window.LOGIN_REVIEW_READY=true;
  setTimeout(synchronize,150);
})();
