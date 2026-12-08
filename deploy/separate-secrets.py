"""One-time env separation; run on the server. Never prints environment values.

python3 separate-secrets.py apply --backup /opt/xiaoan/backups/pre-secrets-20261208
python3 separate-secrets.py rollback --backup /opt/xiaoan/backups/pre-secrets-20261208
Reload/restart and verify the two services after applying; rollback on failure.
"""
from pathlib import Path
import argparse,json,os,shlex,shutil,tempfile

SECRET_NAMES={'DASHSCOPE_API_KEY','TEXT_API_KEY','RETRIEVAL_API_KEY','VISION_API_KEY','ANNOTATION_API_KEY','XIAOAN_BAIDU_APP_KEY'}
def sensitive(name):return name in SECRET_NAMES or name.endswith(('_API_KEY','_APP_KEY','_API_SECRET','_ACCESS_TOKEN'))

def read_env(filename):
    result={}
    if not filename.exists():return result
    for number,line in enumerate(filename.read_text('utf-8').splitlines(),1):
        if not line.strip() or line.lstrip().startswith('#'):continue
        if '=' not in line:raise ValueError('Invalid env assignment: '+filename.name)
        name,raw=line.split('=',1);name=name.strip();raw=raw.strip()
        if not name.replace('_','').isalnum() or name[0].isdigit():raise ValueError('Invalid env name: '+filename.name)
        try:
            if raw.startswith('"'):value=json.loads(raw)
            elif raw.startswith("'"):
                parts=shlex.split(raw);assert len(parts)==1;value=parts[0]
            else:value=raw
            assert isinstance(value,str)
        except Exception:raise ValueError('Invalid env quoting: '+filename.name+':'+str(number)) from None
        if name in result:raise ValueError('Duplicate env name: '+name)
        result[name]=value
    return result

def atomic_write(filename,content,mode):
    descriptor,temporary=tempfile.mkstemp(prefix='.'+filename.name+'-',dir=filename.parent)
    try:
        os.fchmod(descriptor,mode) if hasattr(os,'fchmod') else None
        with os.fdopen(descriptor,'wb') as stream:
            stream.write(content.encode('utf-8') if isinstance(content,str) else content);stream.flush();os.fsync(stream.fileno())
        os.chmod(temporary,mode);os.replace(temporary,filename)
    finally:
        if os.path.exists(temporary):os.unlink(temporary)

def env_text(values):return ''.join(name+'='+json.dumps(value,ensure_ascii=False)+'\n' for name,value in values.items())

def separate(config,units,backup):
    files=[config/'app.env',config/'asr.env',config/'secrets.env',config/'login-candidate.env',units/'xiaoan.service',units/'xiaoan-asr.service']
    if any(p.is_symlink() for p in files):raise ValueError('Refusing to rewrite symlink configuration')
    before={name:read_env(config/(name+'.env')) for name in ['app','asr']};secrets=read_env(config/'secrets.env')
    for values in before.values():
        for name,value in values.items():
            if not sensitive(name):continue
            if name in secrets and secrets[name]!=value:raise ValueError('Conflicting secret variable: '+name)
            secrets[name]=value
    if not secrets.get('DASHSCOPE_API_KEY'):raise ValueError('Shared ASR credential is not configured')
    if any(not sensitive(name) for name in secrets):raise ValueError('Secret env contains unsupported variable names')
    # Validate service edits before writing any configuration.
    service_text={}
    for name in ['xiaoan','xiaoan-asr']:
        text=(units/(name+'.service')).read_text('utf-8');role='app' if name=='xiaoan' else 'asr'
        anchor='EnvironmentFile=/etc/xiaoan/'+role+'.env';assert anchor in text,'Missing role EnvironmentFile'
        if 'EnvironmentFile=/etc/xiaoan/secrets.env' not in text:text=text.replace(anchor,anchor+'\nEnvironmentFile=/etc/xiaoan/secrets.env',1)
        if name=='xiaoan-asr':
            removed=sorted((set(secrets)|SECRET_NAMES)-{'DASHSCOPE_API_KEY'})
            existing={key for line in text.splitlines() if line.startswith('UnsetEnvironment=') for key in line.split('=',1)[1].split()}
            missing=sorted(set(removed)-existing)
            if missing:text=text.replace('EnvironmentFile=/etc/xiaoan/secrets.env','EnvironmentFile=/etc/xiaoan/secrets.env\nUnsetEnvironment='+' '.join(missing),1)
        service_text[name]=text
    backup.mkdir(parents=True,mode=0o700,exist_ok=True);os.chmod(backup,0o700)
    manifest=backup/'manifest.json'
    if manifest.exists():raise ValueError('Backup directory already used; choose a new directory')
    entries=[]
    for filename in files:
        present=filename.exists();entries.append({'path':str(filename),'present':present})
        if present:shutil.copy2(filename,backup/filename.name);os.chmod(backup/filename.name,0o600)
    atomic_write(manifest,json.dumps(entries,indent=2),0o600)
    atomic_write(config/'secrets.env','# Supplier credentials only. Never upload this file.\n'+env_text(secrets),0o600)
    for role,values in before.items():
        remaining={k:v for k,v in values.items() if not sensitive(k)}
        atomic_write(config/(role+'.env'),'# Non-secret runtime settings. Keys are loaded from secrets.env.\n'+env_text(remaining),0o640)
        actual=read_env(config/(role+'.env'))|read_env(config/'secrets.env')
        assert all(actual[k]==v for k,v in values.items()),'Effective role configuration changed'
    for name,text in service_text.items():atomic_write(units/(name+'.service'),text,0o644)
    (config/'login-candidate.env').unlink(missing_ok=True)
    return {'secretVariables':sorted(secrets),'effectiveRoleConfigurationsPreserved':True,'secretFileMode':oct((config/'secrets.env').stat().st_mode&0o777),'unusedCandidateEnvRemoved':True,'backup':str(backup)}

def rollback(backup):
    for item in json.loads((backup/'manifest.json').read_text('utf-8')):
        filename=Path(item['path'])
        if item['present']:
            # Environment files may contain restored secrets; keep all private.
            mode=0o644 if filename.suffix=='.service' else 0o600
            atomic_write(filename,(backup/filename.name).read_bytes(),mode)
        else:filename.unlink(missing_ok=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['apply','rollback']);parser.add_argument('--config',type=Path,default=Path('/etc/xiaoan'));parser.add_argument('--units',type=Path,default=Path('/etc/systemd/system'));parser.add_argument('--backup',type=Path,required=True);args=parser.parse_args()
    try:
        if args.action=='apply':print(json.dumps(separate(args.config,args.units,args.backup)))
        else:rollback(args.backup);print(json.dumps({'rolledBack':True}))
    except Exception as error:raise SystemExit('Environment separation failed: '+str(error))
