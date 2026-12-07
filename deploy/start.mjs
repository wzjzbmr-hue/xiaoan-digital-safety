import {readFile} from 'node:fs/promises';
import {createApplication} from '../src/server/http.mjs';
import {createSignedBaiduProvider} from './baidu-signed-provider.mjs';

let avatarProvider = null;
try {
  avatarProvider = createSignedBaiduProvider({
    appId: process.env.XIAOAN_BAIDU_APP_ID,
    appKey: process.env.XIAOAN_BAIDU_APP_KEY,
    profile: JSON.parse(await readFile(process.env.XIAOAN_BAIDU_PROFILE, 'utf8')),
  });
} catch {
  console.error('Avatar configuration unavailable; other capabilities remain enabled');
}
delete process.env.XIAOAN_BAIDU_APP_ID;
delete process.env.XIAOAN_BAIDU_APP_KEY;
const app = createApplication({avatarProvider});
const port = Number(process.env.PORT ?? 4398);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid server port');
app.server.listen(port, '127.0.0.1', () => console.log('Xiaoan ready on 127.0.0.1:' + app.server.address().port));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  const deadline = setTimeout(() => process.exit(1), 15_000); deadline.unref();
  app.close().then(() => process.exit(0));
});
