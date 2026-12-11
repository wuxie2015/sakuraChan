import {WebSocket, WebSocketServer} from 'ws';
import {endpoint} from './gemini-live.js';

export const translationModel = 'gemini-3.5-live-translate-preview';
const ROUTE = '/api/interpretation';

export function relayInterpretation(client, key, Socket = globalThis.WebSocket, targetLanguageCode = 'zh-Hans') {
  const send = ev => {
    if (client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > 1_000_000) return client.close(1011);
    client.send(JSON.stringify(ev));
  };
  const finish = err => { send(err ? {type: 'error', error: err} : {type: 'done'}); client.close(); };
  if (!key) return finish('请先在 Silk 的 .env.local 配置 Gemini API 密钥。');

  const url = new URL(endpoint); url.searchParams.set('key', key);
  const upstream = new Socket(url); upstream.binaryType = 'arraybuffer';
  let ready = false, ending = false, closed = false, drainTimer, endDeadline;
  const setupTimer = setTimeout(() => finish('同传连接超时，请重试。'), 12000);
  const scheduleDrain = () => { clearTimeout(drainTimer); drainTimer = setTimeout(() => finish(), 2500); };

  client.once('close', () => {
    closed = true; clearTimeout(setupTimer); clearTimeout(drainTimer); clearTimeout(endDeadline);
    if (upstream.readyState < WebSocket.CLOSING) upstream.close();
  });
  client.once('error', () => client.terminate());

  upstream.addEventListener('open', () => {
    if (closed || client.readyState !== WebSocket.OPEN) return;
    upstream.send(JSON.stringify({setup: {
      model: 'models/' + translationModel,
      outputAudioTranscription: {},
      generationConfig: {responseModalities: ['AUDIO'], translationConfig: {targetLanguageCode, echoTargetLanguage: false}},
    }}));
  });
  upstream.addEventListener('message', ({data}) => {
    if (client.readyState !== WebSocket.OPEN) return;
    try {
      const pkt = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
      if (pkt.error) return finish('Gemini 拒绝了同传请求，请检查权限和配额。');
      if ('setupComplete' in pkt && !ready) { clearTimeout(setupTimer); ready = true; send({type: 'ready'}); }
      if (pkt.goAway) return finish('Gemini 同传会话即将到期，请重新开始。');
      const c = pkt.serverContent;
      if (!c) return;
      const transcript = c.outputTranscription?.text;
      if (transcript) send({type: 'transcript', text: transcript});
      for (const {inlineData} of c.modelTurn?.parts ?? []) {
        if (inlineData?.data && /^audio\/(?:pcm|l16)(?:;|$)/i.test(inlineData.mimeType ?? '')) send({type: 'audio', pcm: inlineData.data});
      }
      if (ending && (transcript || c.modelTurn)) scheduleDrain();
    } catch { finish('无法读取 Gemini 的译音。'); }
  });
  upstream.addEventListener('close', e => {
    if (client.readyState !== WebSocket.OPEN) return;
    if (ending && e.code === 1000) finish();
    else finish(e.code === 1008 || e.code === 1011 ? 'Gemini 同传服务暂不可用，请检查模型权限或配额后重试。' : '同传连接已断开，请重试。');
  });
  upstream.addEventListener('error', () => { if (client.readyState === WebSocket.OPEN) finish('无法连接 Gemini 同传服务。'); });

  client.on('message', (data, binary) => {
    if (!ready || ending || upstream.readyState !== WebSocket.OPEN) return;
    if (!binary && data.toString() === 'stop') {
      ending = true;
      upstream.send(JSON.stringify({realtimeInput: {audioStreamEnd: true}}));
      scheduleDrain();
      endDeadline = setTimeout(() => finish(), 8000);
      return;
    }
    if (!binary || !data.length || data.length % 2) return finish('麦克风音频格式不正确。');
    if (upstream.bufferedAmount > 128_000) return finish('上传音频积压，请检查网络后重试。');
    upstream.send(JSON.stringify({realtimeInput: {audio: {mimeType: 'audio/pcm;rate=16000', data: data.toString('base64')}}}));
  });
}

export function mountLiveInterpretation(httpServer, key) {
  if (!httpServer) return;
  const sockets = new WebSocketServer({noServer: true, maxPayload: 8192});
  httpServer.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== ROUTE) return;
    const origin = (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host;
    if (req.headers.origin !== origin || sockets.clients.size >= 3) {
      return socket.end(`HTTP/1.1 ${req.headers.origin !== origin ? '403 Forbidden' : '503 Service Unavailable'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }
    sockets.handleUpgrade(req, socket, head, client => relayInterpretation(client, key));
  });
  httpServer.once('close', () => { for (const c of sockets.clients) c.terminate(); sockets.close(); });
}
