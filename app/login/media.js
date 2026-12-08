(() => {
  'use strict';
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
  window.addEventListener('pagehide',()=>{disposed=true;pause();});
  window.addEventListener('pageshow',()=>{disposed=false;synchronize();});
  setTimeout(synchronize,150);
})();
