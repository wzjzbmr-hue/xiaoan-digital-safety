"""Scoped, reversible login release. Never exports environment or experience logs.
Usage from repo: python deploy/login-release.py prepare|activate|rollback
"""
from pathlib import Path
import subprocess,sys,json,hashlib,secrets,gzip,io,tarfile,re,paramiko

repo=Path(__file__).resolve().parents[1];root=repo.parent
out=repo/'var/login-delivery-20261208';out.mkdir(parents=True,exist_ok=True)
mode=sys.argv[1];assert mode in ['prepare','activate','rollback']
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=repo,text=True).strip();assert re.fullmatch('[a-f0-9]{40}',revision)
host,user,password=[x.strip() for x in (Path.home()/'Desktop/SSH_Connections.txt').read_text('utf-8-sig').splitlines() if x.strip()][:3];assert host=='182.92.212.141'
ssh=paramiko.SSHClient();ssh.load_system_host_keys(str(Path.home()/'.ssh/known_hosts'));ssh.connect(host,username=user,password=password,timeout=15,auth_timeout=15,look_for_keys=False,allow_agent=False);sftp=ssh.open_sftp()
release='/opt/xiaoan/releases/'+revision;backup='/opt/xiaoan/backups/pre-login-20261208';candidate='xiaoan-login-candidate-20261208'
def run(command):
    _,stdout,stderr=ssh.exec_command(command,timeout=120);result=stdout.read().decode();error=stderr.read().decode();code=stdout.channel.recv_exit_status()
    if code:raise RuntimeError('Remote operation failed: '+error[:1200])
    return result
def write(filename,value,mode=0o600):
    with sftp.open(filename,'wb') as f:f.write(value.encode() if isinstance(value,str) else value)
    sftp.chmod(filename,mode)
def python(code):return run("python3 - <<'PY'\n"+code+"\nPY")
def rollback():
    run('set -eu\ncp '+backup+'/app.env /etc/xiaoan/app.env\ncp '+backup+'/proxy.conf /etc/nginx/snippets/xiaoan-proxy.conf\ncp '+backup+'/locations.conf /etc/nginx/snippets/xiaoan-locations.conf\nln -s "$(cat '+backup+'/release.path)" /opt/xiaoan/current.rollback\nmv -Tf /opt/xiaoan/current.rollback /opt/xiaoan/current\nsystemctl restart xiaoan\nnginx -t\nsystemctl reload nginx')
try:
  if mode=='prepare':
    assert not subprocess.check_output(['git','status','--porcelain'],cwd=repo),'Commit candidate first'
    archive=subprocess.check_output(['git','archive','--format=tar',revision,'app','src','assets','design/styles.css','deploy','package.json'],cwd=repo);bundle=gzip.compress(archive)
    run('set -eu\ninstall -d -m 700 '+backup+'\nif [ ! -f '+backup+'/release.path ]; then readlink -f /opt/xiaoan/current > '+backup+'/release.path; cp /etc/xiaoan/app.env '+backup+'/app.env; cp /etc/nginx/snippets/xiaoan-proxy.conf '+backup+'/proxy.conf; cp /etc/nginx/snippets/xiaoan-locations.conf '+backup+'/locations.conf; fi\ninstall -d -m 755 '+release)
    python("import sqlite3\ns=sqlite3.connect('/var/lib/xiaoan/xiaoan.sqlite');d=sqlite3.connect('"+backup+"/xiaoan.sqlite');s.backup(d);d.close();s.close()")
    write(release+'.tar.gz',bundle)
    run('set -eu\ntest "$(sha256sum '+release+'.tar.gz | cut -d\" \" -f1)" = '+hashlib.sha256(bundle).hexdigest()+'\ntar -xzf '+release+'.tar.gz -C '+release)
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:manifest={m.name:hashlib.sha256(tar.extractfile(m).read()).hexdigest() for m in tar.getmembers() if m.isfile()}
    write(release+'/release.json',json.dumps({'revision':revision,'files':manifest}),0o644)
    access=json.loads((root/'work/server-deploy-20261207/private-access.json').read_text('utf-8-sig'));salt=secrets.token_bytes(16)
    config={'username':access['username'],'salt':salt.hex(),'hash':hashlib.scrypt(access['password'].encode(),salt=salt,n=32768,r=8,p=1,maxmem=64*1024*1024,dklen=32).hex()}
    try:sftp.stat('/etc/xiaoan/login-credentials.json')
    except FileNotFoundError:write('/etc/xiaoan/login-credentials.json',json.dumps(config),0o640)
    run('set -eu\nchown root:xiaoan /etc/xiaoan/login-credentials.json\ninstall -d -o xiaoan -g xiaoan -m 700 /var/lib/xiaoan/login-candidate-20261208')
    python("from pathlib import Path\np=Path('/etc/xiaoan/app.env');lines=[x for x in p.read_text().splitlines() if not x.startswith(('PORT=','XIAOAN_DATA_DIR=','LOGIN_REQUIRED=','LOGIN_CREDENTIALS_FILE='))]\nPath('/etc/xiaoan/login-candidate.env').write_text('\\n'.join(lines)+'\\nPORT=4399\\nXIAOAN_DATA_DIR=/var/lib/xiaoan/login-candidate-20261208\\nLOGIN_REQUIRED=true\\nLOGIN_CREDENTIALS_FILE=/etc/xiaoan/login-credentials.json\\n')")
    run('set -eu\nchown root:xiaoan /etc/xiaoan/login-candidate.env\nchmod 640 /etc/xiaoan/login-candidate.env\nsystemd-run --unit='+candidate+' --collect --property=User=xiaoan --property=Group=xiaoan --property=WorkingDirectory='+release+' --property=EnvironmentFile=/etc/xiaoan/secrets.env --property=UMask=0077 /opt/xiaoan/runtime/node/bin/node --env-file=/etc/xiaoan/login-candidate.env deploy/start.mjs')
    # Private candidate test input is removed immediately after use.
    write('/etc/xiaoan/login-candidate-test.json',json.dumps({'username':access['username'],'password':access['password']}))
    report=python("""import urllib.request,urllib.error,json,time,pathlib,hashlib
base='http://127.0.0.1:4399';jar={}
def req(path,data=None):
 r=urllib.request.Request(base+path,data=None if data is None else json.dumps(data).encode(),headers={'Origin':base,'Content-Type':'application/json','Cookie':'; '.join(k+'='+v for k,v in jar.items())})
 try:f=urllib.request.urlopen(r,timeout=15)
 except urllib.error.HTTPError as e:f=e
 for c in f.headers.get_all('Set-Cookie',[]):
  k,v=c.split(';')[0].split('=',1);jar[k]=v
 return f.status,json.load(f)
for _ in range(30):
 try:code,_=req('/api/auth/session');break
 except OSError:time.sleep(.2)
assert req('/api/status')[0]==401
p=pathlib.Path('/etc/xiaoan/login-candidate-test.json')
try:assert req('/api/auth/login',json.loads(p.read_text()))[0]==200
finally:p.unlink(missing_ok=True)
assert req('/api/status')[0]==200
jar.pop('__Host-xiaoan_session');assert req('/api/status')[0]==200
saved=dict(jar);assert req('/api/auth/logout',{})[0]==200;jar=saved;assert req('/api/status')[0]==401
r=pathlib.Path('"""+release+"""');manifest=json.loads((r/'release.json').read_text());assert all(hashlib.sha256((r/p).read_bytes()).hexdigest()==v for p,v in manifest['files'].items())
print(json.dumps({'candidatePort':4399,'unauthorizedDenied':True,'login':True,'deviceOnly':True,'logoutReplayDenied':True,'manifestFiles':len(manifest['files']),'revision':manifest['revision']}))
""")
    (out/'candidate.json').write_text(report,'utf-8');print(report)
  elif mode=='activate':
    prepared=json.loads((out/'candidate.json').read_text('utf-8'));assert prepared['revision']==revision
    try:
      python("from pathlib import Path\np=Path('/etc/xiaoan/app.env');s=p.read_text();assert 'LOGIN_REQUIRED=' not in s;p.write_text(s.rstrip()+'\\nLOGIN_REQUIRED=true\\nLOGIN_CREDENTIALS_FILE=/etc/xiaoan/login-credentials.json\\n')")
      run('set -eu\nln -s '+release+' /opt/xiaoan/current.next\nmv -Tf /opt/xiaoan/current.next /opt/xiaoan/current\nsystemctl restart xiaoan')
      check=python("import urllib.request,urllib.error,time\nfor _ in range(40):\n try:urllib.request.urlopen('http://127.0.0.1:4398/api/status',timeout=3)\n except urllib.error.HTTPError as e:\n  if e.code==401:print('GATE_READY');break\n except OSError:pass\n time.sleep(.2)\nelse:raise RuntimeError('Production authentication gate not ready')")
      assert 'GATE_READY' in check
      write('/etc/nginx/snippets/xiaoan-proxy.conf',(repo/'deploy/nginx-proxy.conf').read_bytes(),0o644)
      write('/etc/nginx/snippets/xiaoan-locations.conf',(repo/'deploy/nginx-locations.conf').read_bytes(),0o644)
      run('set -eu\nnginx -t\nsystemctl reload nginx\nsystemctl is-active xiaoan xiaoan-asr')
      run('systemctl stop '+candidate)
      (out/'deployment.json').write_text(json.dumps({'date':'2026-12-08','revision':revision,'entry':'https://182.92.212.141/login/','backup':backup,'status':'deployed-public-verification-pending'},indent=2),'utf-8');print('DEPLOYED '+revision)
    except Exception:
      rollback();raise
  else:rollback();print('RESTORED_PRE_LOGIN_RELEASE')
finally:sftp.close();ssh.close()
