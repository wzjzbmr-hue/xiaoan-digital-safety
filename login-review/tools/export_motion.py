from pathlib import Path
import re,base64,subprocess,hashlib,json
root=Path(__file__).resolve().parents[1]
workspace=root.parents[1]
source=workspace/'outputs/知识图谱-离线HTML幻灯片-20261126/电力安全数智管控-动态谢幕-离线.html'
source_hash=hashlib.sha256(source.read_bytes()).hexdigest()
assert source_hash=='3cae8e6655eccda8ea5bae88cfd77d57277a420412a685b0bc9e31c2e7d03dd0','Reference HTML changed; review it before export'
text=source.read_text(encoding='utf-8')
embedded=re.search(r'<script[^>]*id="embedded-video"[^>]*>(.*?)</script>',text,re.S).group(1).strip()
raw=base64.b64decode(embedded.split(',',1)[1])
temp=root/'tools/reference-embedded.mp4';temp.write_bytes(raw)
ff=workspace/'work/media-deps/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe'
target=root/'assets/reference-loop.mp4'
try:
 subprocess.run([str(ff),'-hide_banner','-loglevel','error','-y','-i',str(temp),'-vf','crop=1220:860:700:100,scale=1024:-2:flags=lanczos','-r','24','-an','-c:v','libx264','-preset','slow','-tune','animation','-crf','21','-pix_fmt','yuv420p','-profile:v','high','-level','4.0','-g','48','-movflags','+faststart',str(target)],check=True)
 subprocess.run([str(ff),'-hide_banner','-loglevel','error','-y','-i',str(target),'-frames:v','1','-c:v','libwebp','-quality','94',str(root/'assets/reference-poster.webp')],check=True)
finally:temp.unlink(missing_ok=True)
record={'referenceHtml':str(source.relative_to(workspace)).replace(chr(92),'/'),'referenceHtmlSha256':source_hash,'embeddedMp4Sha256':hashlib.sha256(raw).hexdigest(),'embeddedMp4Bytes':len(raw),'derivation':'Extract actual embedded MP4, crop [700,100,1220,860], resize and compress. No reconstruction of nodes, labels, links, materials, colours or rotation.','crop':{'x':700,'y':100,'width':1220,'height':860},'observedLabelBounds':{'minX':755,'maxX':1845,'minY':160,'maxY':885.46},'sourcePeriodSeconds':36,'sharedByVariants':['a','b','c'],'outputBytes':target.stat().st_size,'outputSha256':hashlib.sha256(target.read_bytes()).hexdigest(),'supersedes':'580d600 rematerialized topology preview was the wrong visual reference'}
(root/'reference-provenance.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
(root/'motion-export.json').write_text(json.dumps([{'file':'reference-loop.mp4','sharedByVariants':['a','b','c'],'width':1024,'height':722,'fps':24,'seconds':36,'frames':864,'codec':'H.264 High / yuv420p','audio':False,'faststart':True,'bytes':record['outputBytes'],'sha256':record['outputSha256']}],indent=2),encoding='utf-8')
print(json.dumps({'correctReference':True,'bytes':record['outputBytes'],'referenceSha256':source_hash}))
