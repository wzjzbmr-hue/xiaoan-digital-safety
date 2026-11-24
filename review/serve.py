from pathlib import Path
import http.server,functools,argparse
ROOT=Path(__file__).resolve().parent
PRIVATE=ROOT.parents[1]/'work/ui-review-20261125'
REFERENCES={'/reference/sunburst-lightning.png':PRIVATE/'sunburst-lightning.png','/reference/board/original.html':PRIVATE/'board/dashboard.html','/reference/flare-bi.png':PRIVATE/'flare-bi.png','/map.html':PRIVATE/'map.html','/reference/person.jpg':PRIVATE/'flare-voice.png','/reference/site.png':Path('C:/Users/popka/Documents/test.png'),'/reference/speech.wav':PRIVATE/'speech.wav','/reference/flare-voice.png':PRIVATE/'flare-voice.png','/reference/flare-home.png':PRIVATE/'flare-home.png','/reference/sunburst-motion.png':PRIVATE/'sunburst-motion.png'}
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**k):super().__init__(*a,directory=str(ROOT),**k)
 def do_GET(self):
  if self.path.split('?')[0]=='/reference/board/dashboard.html':
   source=(PRIVATE/'board/dashboard.html').read_bytes().decode('utf-8')
   content=source.replace('</head>','<link rel="stylesheet" href="/board-theme.css"></head>',1)
   index=content.rfind('</body>')
   if index<0:raise ValueError('Missing outer body boundary')
   content=(content[:index]+'<script type="module" src="/board-presentation.mjs"></script>'+content[index:]).encode('utf-8')
   self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(content)));self.end_headers();self.wfile.write(content);return
  super().do_GET()
 def log_message(self,*a):pass
 def translate_path(self,path):
  clean=path.split('?')[0]
  if clean in REFERENCES:return str(REFERENCES[clean])
  if clean.startswith('/reference/board/'):
   p=(PRIVATE/'board'/clean.removeprefix('/reference/board/')).resolve()
   if (PRIVATE/'board').resolve()in p.parents:return str(p)
  if clean.startswith('/bi-captures/'):
   p=(PRIVATE/'bi-captures'/clean.removeprefix('/bi-captures/')).resolve()
   if(PRIVATE/'bi-captures').resolve()in p.parents:return str(p)
  if clean.startswith('/captures/'):
   p=(PRIVATE/'captures'/clean.removeprefix('/captures/')).resolve()
   if(PRIVATE/'captures').resolve()in p.parents:return str(p)
  return super().translate_path(path)
 def end_headers(self):
  self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');super().end_headers()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=4396);a=p.parse_args()
 with http.server.ThreadingHTTPServer(('127.0.0.1',a.port),Handler)as server:
  print(f'UI review http://127.0.0.1:{a.port}/ (local only, no APIs)',flush=True);server.serve_forever()
