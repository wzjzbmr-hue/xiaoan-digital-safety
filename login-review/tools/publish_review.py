from pathlib import Path
import json,hashlib,paramiko,posixpath,subprocess

root=Path(__file__).resolve().parents[1]
qa=json.loads((root/'verification.json').read_text(encoding='utf-8'))
assert qa['passed']>=60 and qa['failed']==0
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root.parent,text=True).strip()
host,user,password=[x.strip() for x in (Path.home()/'Desktop/SSH_Connections.txt').read_text(encoding='utf-8-sig').splitlines() if x.strip()][:3]
assert host=='182.92.212.141'
destination='/opt/videobook/current/output/xiaoan-login-review-20261207'
files=[root/n for n in ['index.html','a.html','b.html','c.html','login.css','login.js','verification.json','motion-export.json','reference-provenance.json','playback-verification.json']]
files+=list((root/'assets').glob('*.mp4'))+list((root/'assets').glob('*.webp'))+list((root/'screenshots').glob('*.png'))
for source in files:
    key=source.relative_to(root).as_posix()
    if key in qa['sourceSha256']:assert hashlib.sha256(source.read_bytes()).hexdigest()==qa['sourceSha256'][key],key
ssh=paramiko.SSHClient();ssh.load_system_host_keys(str(Path.home()/'.ssh/known_hosts'))
ssh.connect(host,username=user,password=password,timeout=15,auth_timeout=15,look_for_keys=False,allow_agent=False)
try:
    _,o,e=ssh.exec_command('install -d -m 755 '+destination+' '+destination+'/assets '+destination+'/screenshots',timeout=15)
    assert o.channel.recv_exit_status()==0
    sftp=ssh.open_sftp();manifest={}
    for source in files:
        name=source.relative_to(root).as_posix();target=posixpath.join(destination,name)
        assert target.startswith(destination+'/')
        sftp.put(str(source),target);sftp.chmod(target,0o644)
        manifest[name]=hashlib.sha256(source.read_bytes()).hexdigest()
    remote_manifest={'reviewCode':revision,'sha256':manifest}
    with sftp.open(destination+'/public-manifest.json','w') as f:f.write(json.dumps(remote_manifest,indent=2))
    sftp.chmod(destination+'/public-manifest.json',0o644);sftp.close()
    command="python3 - <<'PY'\nfrom pathlib import Path\nimport json,hashlib,subprocess\nr=Path('"+destination+"');m=json.loads((r/'public-manifest.json').read_text());bad=[p for p,d in m['sha256'].items() if hashlib.sha256((r/p).read_bytes()).hexdigest()!=d]\nprint(json.dumps({'files':len(m['sha256']),'mismatches':bad,'productionRelease':str(Path('/opt/xiaoan/current').resolve()),'productionActive':subprocess.check_output(['systemctl','is-active','xiaoan'],text=True).strip()}))\nPY"
    _,o,e=ssh.exec_command(command,timeout=20);receipt=json.loads(o.read().decode());assert o.channel.recv_exit_status()==0
    assert not receipt['mismatches'] and receipt['productionActive']=='active'
    receipt.update({'url':'https://182.92.212.141/videobook/xiaoan-login-review-20261207/','reviewCommit':revision})
    (root/'publication.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(receipt,ensure_ascii=False))
finally:ssh.close()
