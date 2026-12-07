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
  let userPaused=false,visible=true,loaded=false,disposed=false,motionOptIn=false;
  const staticPreferred=()=>reduced.matches&&!motionOptIn;
  const shouldPlay=()=>!userPaused&&!staticPreferred()&&!document.hidden&&visible&&!disposed;
  function updateMotionControl(){
    motionButton.setAttribute('aria-pressed',String(video.paused||staticPreferred()));
    motionButton.disabled=false;
    motionText.textContent=video.error?'重试动画':video.paused?'播放动画':'暂停动画';
    video.dataset.playbackState=staticPreferred()?'static':video.error?'error':video.paused?'paused':video.readyState<3?'loading':'playing';
  }
  function pause(){video.pause();updateMotionControl();}
  function synchronize(){
    if(!shouldPlay()){pause();return;}
    if(!loaded){video.src=video.dataset.src;loaded=true;}
    // Native play() marks paused=false while waiting for data. Repeated init/
    // visibility notifications must not create competing play completions.
    if(!video.paused){updateMotionControl();return;}
    video.play().then(()=>{
      // Check the current intention; an older completion must never pause a
      // newer playback that is still wanted.
      if(!shouldPlay())video.pause();
      updateMotionControl();
    }).catch(error=>{
      if(error.name!=='AbortError'&&video.paused)video.dataset.playing='false';
      updateMotionControl();
    });
    updateMotionControl();
  }
  video.addEventListener('playing',()=>{if(!shouldPlay()){pause();return;}video.dataset.playing='true';updateMotionControl();});
  video.addEventListener('pause',updateMotionControl);
  video.addEventListener('waiting',updateMotionControl);
  video.addEventListener('error',()=>{video.dataset.playing='false';updateMotionControl();});
  motionButton.addEventListener('click',()=>{
    // Respect the OS preference initially; allow an explicit, non-persistent
    // play choice instead of leaving a disabled, unrecoverable control.
    if(staticPreferred()){motionOptIn=true;document.body.dataset.motionOptIn='true';}
    userPaused=!video.paused;
    if(video.error){video.load();userPaused=false;}
    synchronize();
  });
  document.addEventListener('visibilitychange',synchronize);
  reduced.addEventListener('change',()=>{motionOptIn=false;delete document.body.dataset.motionOptIn;synchronize();});
  new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;synchronize();},{threshold:.05}).observe(video);
  window.addEventListener('pagehide',()=>{clearTimeout(timer);disposed=true;pause();});
  window.addEventListener('pageshow',()=>{disposed=false;synchronize();});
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
