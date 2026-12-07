import {createHmac} from 'node:crypto';

// Deployment-only assembly. Business/UI code receives the existing avatar contract.
export function createSignedBaiduProvider({appId, appKey, profile, now = Date.now}) {
  if (!/^i-[A-Za-z0-9]{8,22}$/.test(appId ?? '') || !/^[A-Za-z0-9]{16,36}$/.test(appKey ?? '') || !profile?.figureId) {
    throw Error('Missing private Baidu application configuration');
  }
  const origin = 'https://open.xiling.baidu.com';
  const fields = ['figureId','cameraId','resolutionWidth','resolutionHeight','ttsPer','ttsSpeed','ttsPitch','ttsVolume','videoBg','mode','autoChromaKey','chromaEffects','cp-positionV2','cp-ttsLan','cp-ttsModel','cp-ttsSplit','cp-autoAnimoji'];
  return {frameOrigins: [origin], async session({signal} = {}) {
    signal?.throwIfAborted();
    const expires = new Date(now() + 30 * 60_000).toISOString();
    const signature = createHmac('sha256', appKey).update(appId + expires).digest('hex');
    const url = new URL('/cloud/realtime', origin);
    for (const field of fields) {
      const value = profile[field];
      if (['string','number','boolean'].includes(typeof value)) url.searchParams.set(field, String(value));
    }
    url.searchParams.set('token', [appId, signature, expires].join('/'));
    for (const [key, value] of Object.entries({initMode:'noAudio',showDebugger:'false',closeLog:'true','cp-inactiveDisconnectSec':'120','cp-preAlertSec':'20'})) url.searchParams.set(key, value);
    return {url: url.href};
  }};
}
