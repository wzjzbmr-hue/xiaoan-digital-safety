const preferenceKey='xiaoan.microphone.device';
export class MicrophoneDevices {
  constructor({mediaDevices=globalThis.navigator?.mediaDevices,storage,onChange=()=>{},onSelect=async()=>{}}={}){
    Object.assign(this,{mediaDevices,storage,onChange,onSelect});this.destroyed=false;this.refreshEpoch=0;
    let selectedId='';try{this.storage=storage===undefined?globalThis.localStorage:storage;selectedId=this.storage?.getItem(preferenceKey)||'';}catch{}
    this.currentId=selectedId;
    this.value={selectedId,items:[],loading:true,switching:false,error:''};
    this.changed=()=>void this.refresh();mediaDevices?.addEventListener?.('devicechange',this.changed);
  }
  state(){return structuredClone(this.value);}
  emit(){if(!this.destroyed)this.onChange(this.state());}
  async refresh(){
    const epoch=++this.refreshEpoch;
    try{
      const devices=await this.mediaDevices?.enumerateDevices?.();if(this.destroyed||epoch!==this.refreshEpoch)return;
      this.value.items=(devices||[]).filter(d=>d.kind==='audioinput'&&d.deviceId&&!['default','communications'].includes(d.deviceId)).map((d,i)=>({id:d.deviceId,label:d.label||'麦克风 '+(i+1)}));
      this.value.loading=false;this.emit();
    }catch{if(!this.destroyed&&epoch===this.refreshEpoch){this.value.loading=false;this.value.error='无法读取麦克风列表，请检查浏览器权限。';this.emit();}}
  }
  async select(id){
    if(this.destroyed||this.value.switching)return false;
    if(id&&!this.value.items.some(d=>d.id===id)){this.value.error='这个麦克风已不可用，请选择其他设备。';this.emit();return false;}
    const previous=this.currentId;if(id===previous)return true;
    this.value.selectedId=id;this.value.switching=true;this.value.error='';this.emit();
    try{
      await this.onSelect(id);if(this.destroyed)return false;
      this.currentId=id;try{this.storage?.setItem(preferenceKey,id);}catch{}
      return true;
    }catch(error){if(!this.destroyed){this.value.selectedId=previous;this.value.error=error.name==='AbortError'?'麦克风切换已取消。':error.message||'麦克风切换失败，请重试。';}return false;}
    finally{if(!this.destroyed){this.value.switching=false;this.emit();void this.refresh();}}
  }
  destroy(){this.destroyed=true;this.refreshEpoch++;this.mediaDevices?.removeEventListener?.('devicechange',this.changed);}
}
