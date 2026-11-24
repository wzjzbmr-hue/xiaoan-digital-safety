const textFallback = '可以继续用文字提问。';

export function microphoneAvailability(context = globalThis) {
  if (!context.isSecureContext) {
    return '当前页面的连接未获浏览器信任，麦克风不可用。请使用浏览器信任的 HTTPS 地址或本机页面。' + textFallback;
  }
  const policy = context.document?.permissionsPolicy ?? context.document?.featurePolicy;
  if (policy?.allowsFeature?.('microphone') === false) {
    return '当前页面禁止访问麦克风。请在浏览器中直接打开演示链接。' + textFallback;
  }
  if (typeof context.navigator?.mediaDevices?.getUserMedia !== 'function') {
    return '当前浏览器不能访问麦克风。请尝试用 Edge 或 Chrome 直接打开。' + textFallback;
  }
  return '';
}

export function voiceAvailability(context = globalThis) {
  const blocked = microphoneAvailability(context);
  if (blocked) return blocked;
  if (!(context.SpeechRecognition || context.webkitSpeechRecognition)) {
    return '当前浏览器不支持此语音识别。请尝试用 Edge 或 Chrome 直接打开。' + textFallback;
  }
  return '';
}

export function microphoneFailureMessage(error) {
  const messages = {
      NotAllowedError: '麦克风权限被拒绝。请在地址栏的站点权限和系统设置中允许麦克风。',
      PermissionDeniedError: '麦克风权限被拒绝。请在地址栏的站点权限和系统设置中允许麦克风。',
      SecurityError: '浏览器阻止了麦克风访问。请检查站点权限和页面连接。',
      NotFoundError: '找不到可用的麦克风。请连接设备后重试。',
      OverconstrainedError: '选中的麦克风不可用。请选择其他麦克风或系统默认设备后重试。',
      NotReadableError: '麦克风无法读取。请检查系统输入设备，关闭可能占用麦克风的其他应用后重试。',
      TrackStartError: '麦克风无法启动。请检查系统输入设备，关闭可能占用麦克风的其他应用后重试。',
      AbortError: '麦克风启动中断。请重新选择输入设备后重试。',
  };
  return (messages[error?.name] ?? '麦克风未能启动。请检查浏览器和系统的麦克风设置。') + textFallback;
}

export async function checkMicrophone(mediaDevices, deviceId = '') {
  try {
    const stream = await mediaDevices.getUserMedia({audio: deviceId ? {deviceId:{exact:deviceId}} : true, video: false});
    for (const track of stream.getTracks()) track.stop();
  } catch (error) {
    throw new Error(microphoneFailureMessage(error), {cause: error});
  }
}

export function recognitionFailureMessage(code) {
  if (code === 'NotAllowedError') code = 'not-allowed';
  if (code === 'NotSupportedError') code = 'service-not-allowed';
  const messages = {
    'not-allowed': '浏览器没有允许语音识别。请检查站点的麦克风权限。',
    'service-not-allowed': '当前浏览器的语音识别服务不可用。',
    'audio-capture': '语音识别没有读到麦克风。请检查系统的默认输入设备。',
    'language-not-supported': '当前语音识别服务不支持中文。',
    'no-speech': '没有听到清楚的语音，可以再试一次。',
    network: '浏览器的语音识别服务连接失败。请检查网络或换用浏览器。',
  };
  return (messages[code] ?? '语音识别未能完成。') + textFallback;
}
