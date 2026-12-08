"""Synthetic configuration migration tests; no network or real credentials."""
from pathlib import Path
import unittest,tempfile,importlib.util,os

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('separate_secrets',ROOT/'deploy/separate-secrets.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class SeparationTests(unittest.TestCase):
    def setUp(self):
        parent=ROOT/'var/env-separation-tests';parent.mkdir(parents=True,exist_ok=True)
        temporary=tempfile.TemporaryDirectory(dir=parent);self.root=Path(temporary.name)
        def cleanup():
            assert self.root.resolve().is_relative_to(parent.resolve());temporary.cleanup()
        self.addCleanup(cleanup)
        self.config=self.root/'config';self.config.mkdir();self.units=self.root/'units';self.units.mkdir();self.backup=self.root/'backup'
        self.original={'app':{'DASHSCOPE_API_KEY':'synthetic-shared-key','RETRIEVAL_API_KEY':'synthetic-independent-key','XIAOAN_BAIDU_APP_KEY':'synthetic-avatar-key','ASR_SERVICE_URL':'ws://127.0.0.1:8792/','LOGIN_REQUIRED':'true'},'asr':{'DASHSCOPE_API_KEY':'synthetic-shared-key','ASR_PORT':'8792','EXPERIENCE_LOG_DIR':''}}
        for role,values in self.original.items():(self.config/(role+'.env')).write_text(module.env_text(values),'utf-8')
        (self.config/'login-candidate.env').write_text(module.env_text(self.original['app']),'utf-8')
        for name,role in [('xiaoan','app'),('xiaoan-asr','asr')]:(self.units/(name+'.service')).write_text('[Service]\nEnvironmentFile=/etc/xiaoan/'+role+'.env\nUser=xiaoan\n[Install]\nWantedBy=multi-user.target\n','utf-8')
    def test_single_file_preserves_values_and_limits_asr(self):
        report=module.separate(self.config,self.units,self.backup);secret=module.read_env(self.config/'secrets.env')
        self.assertEqual(len(secret),3);self.assertTrue(report['effectiveRoleConfigurationsPreserved'])
        for role,values in self.original.items():
            runtime=module.read_env(self.config/(role+'.env'));self.assertFalse(any(module.sensitive(k) for k in runtime));effective=runtime|secret
            self.assertTrue(all(effective[k]==v for k,v in values.items()))
        text=(self.units/'xiaoan-asr.service').read_text('utf-8');removed={v for line in text.splitlines() if line.startswith('UnsetEnvironment=') for v in line.split('=',1)[1].split()}
        self.assertIn('RETRIEVAL_API_KEY',removed);self.assertIn('XIAOAN_BAIDU_APP_KEY',removed);self.assertNotIn('DASHSCOPE_API_KEY',removed)
        self.assertFalse((self.config/'login-candidate.env').exists())
        if os.name!='nt':self.assertEqual((self.config/'secrets.env').stat().st_mode&0o777,0o600)
        self.assertNotIn('synthetic-',str(report))
    def test_conflicting_shared_credentials_refuse_before_writes(self):
        values=self.original['asr']|{'DASHSCOPE_API_KEY':'synthetic-different-key'};(self.config/'asr.env').write_text(module.env_text(values),'utf-8')
        with self.assertRaisesRegex(ValueError,'Conflicting secret variable'):module.separate(self.config,self.units,self.backup)
        self.assertFalse((self.config/'secrets.env').exists());self.assertFalse(self.backup.exists())
    def test_rollback_restores_original_files_and_removes_created_secret_file(self):
        originals={p:p.read_bytes() for p in [*self.config.iterdir(),*self.units.iterdir()]};module.separate(self.config,self.units,self.backup);module.rollback(self.backup)
        for p,content in originals.items():self.assertEqual(p.read_bytes(),content)
        self.assertFalse((self.config/'secrets.env').exists())
    def test_repeat_with_fresh_backup_does_not_duplicate_service_settings(self):
        module.separate(self.config,self.units,self.backup);before=(self.units/'xiaoan-asr.service').read_bytes();module.separate(self.config,self.units,self.root/'second-backup')
        self.assertEqual(before,(self.units/'xiaoan-asr.service').read_bytes())
    def test_committed_examples_have_no_filled_secret_values(self):
        for filename in ['.env.example','deploy/secrets.env.example']:
            self.assertTrue(all(not value for name,value in module.read_env(ROOT/filename).items() if module.sensitive(name)))

if __name__=='__main__':unittest.main()
