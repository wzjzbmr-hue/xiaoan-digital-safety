import {readFile} from 'node:fs/promises';
import {createApplication} from '../src/server/http.mjs';
import {createSignedBaiduProvider} from './baidu-signed-provider.mjs';

const avatarProvider = createSignedBaiduProvider({
  appId: process.env.XIAOAN_BAIDU_APP_ID,
  appKey: process.env.XIAOAN_BAIDU_APP_KEY,
  profile: JSON.parse(await readFile(process.env.XIAOAN_BAIDU_PROFILE, 'utf8')),
});
delete process.env.XIAOAN_BAIDU_APP_ID;
delete process.env.XIAOAN_BAIDU_APP_KEY;
const app = createApplication({avatarProvider});
app.server.listen(4398, '127.0.0.1', () => console.log('Xiaoan ready on 127.0.0.1:4398'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  const deadline = setTimeout(() => process.exit(1), 15_000); deadline.unref();
  app.close().then(() => process.exit(0));
});
