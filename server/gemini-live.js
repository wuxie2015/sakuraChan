export const model = 'gemini-3.8-live';
export const endpoint = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const VOICE = 'Aoede';
const INSTRUCTION = '你的名字是 Silk。你是屏幕中的对话伙伴。用用户使用的语言自然地口语回答，默认简短，必要时可以详细解释。避免读出 Markdown 格式。';

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(pcm.length + 36, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]).toString('base64');
}

export function speakWithGemini({key, text, history, signal, onEvent, systemInstruction = INSTRUCTION, Socket = globalThis.WebSocket}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消请求。'));
    const url = new URL(endpoint); url.searchParams.set('key', key);
    const socket = new Socket(url); socket.binaryType = 'arraybuffer';
    const chunks = [];
    let bytes = 0, transcript = '', settled = false, ready = false;
    const finish = (err, reply) => {
      if (settled) return;
      settled = true; clearTimeout(timeout); signal?.removeEventListener('abort', abort);
      if (socket.readyState < 2) socket.close();
      err ? reject(err) : resolve(reply);
    };
    const abort = () => finish(new Error('已取消请求。'));
    const timeout = setTimeout(() => finish(new Error('等待 Gemini 语音超时，请重试。')), 60000);
    signal?.addEventListener('abort', abort, {once: true});

    socket.addEventListener('open', () => socket.send(JSON.stringify({setup: {
      model: 'models/' + model,
      generationConfig: {responseModalities: ['AUDIO'], speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: VOICE}}}},
      ...(history.length && {historyConfig: {initialHistoryInClientContent: true}}),
      systemInstruction: {parts: [{text: systemInstruction}]},
      outputAudioTranscription: {},
    }})));
    socket.addEventListener('message', ev => {
      if (settled) return;
      try {
        const pkt = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
        if (pkt.error) return finish(new Error('Gemini 拒绝了请求，请检查密钥权限与配额。'));
        if (pkt.setupComplete && !ready) {
          ready = true;
          if (history.length) socket.send(JSON.stringify({clientContent: {turns: history.map(({role, text}) => ({role, parts: [{text}]})), turnComplete: true}}));
          socket.send(JSON.stringify({realtimeInput: {text}}));
        }
        const c = pkt.serverContent;
        if (!c) return;
        const delta = c.outputTranscription?.text ?? '';
        if (delta) { transcript += delta; onEvent?.({type: 'transcript', text: delta}); }
        for (const {inlineData} of c.modelTurn?.parts ?? []) {
          if (!/^audio\/(?:pcm|l16)(?:;|$)/i.test(inlineData?.mimeType ?? '')) continue;
          const chunk = Buffer.from(inlineData.data, 'base64');
          if (!chunk.length || chunk.length % 2) continue;
          if ((bytes += chunk.length) > 8_000_000) return finish(new Error('Gemini 的语音回复过长，请缩短请求。'));
          if (onEvent) onEvent({type: 'audio', pcm: inlineData.data}); else chunks.push(chunk);
        }
        if (c.turnComplete) {
          if (bytes < 480) return finish(new Error('Gemini 这次没有返回可播放的语音，请重试。'));
          finish(null, {transcript: transcript.trim(), model, ...(!onEvent && {audio: wav(Buffer.concat(chunks, bytes))})});
        }
      } catch { finish(new Error('无法读取 Gemini 的语音回复。')); }
    });
    socket.addEventListener('close', e => finish(new Error(e.code === 1008 ? 'Gemini 拒绝连接，请检查 API 密钥、模型权限与配额。' : 'Gemini Live 连接已断开，请检查网络或稍后重试。')));
    socket.addEventListener('error', () => finish(new Error('无法连接 Gemini Live，请检查网络与 API 密钥。')));
  });
}

export function dialogueMiddleware(key, speak = speakWithGemini) {
  let active = 0;
  return async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/dialogue') return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => { if (!res.destroyed) { res.writeHead(status); res.end(JSON.stringify(body)); } };
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return send(403, {error: '仅支持同源请求。'});
    if (req.method !== 'POST') return send(405, {error: '请用 POST 发送对话。'});
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415, {error: '请求需要为 JSON。'});
    if (!key) return send(503, {error: '尚未配置 Gemini API 密钥。请在项目 .env.local 设置 GEMINI_API_KEY 后重启。'});
    if (active >= 3) return send(429, {error: '当前对话请求较多，请稍后再试。'});

    const stream = req.headers.accept === 'application/x-ndjson';
    const writeEvent = ev => {
      if (res.destroyed) return;
      if (!res.headersSent) { res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8'); res.writeHead(200); }
      res.write(JSON.stringify(ev) + '\n');
    };
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    active++;
    try {
      let size = 0; const chunks = [];
      for await (const c of req.iterator({destroyOnReturn: false})) {
        if ((size += c.length) > 64_000) { req.resume(); return send(413, {error: '对话内容过长。'}); }
        chunks.push(c);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, {error: '请求内容格式有误。'}); }
      const text = typeof input?.text === 'string' ? input.text.trim() : '';
      if (!text || text.length > 1500) return send(400, {error: '请输入 1 到 1500 个字符。'});
      const history = Array.isArray(input.history) ? input.history.slice(-12)
        .filter(t => ['user', 'model'].includes(t?.role) && typeof t.text === 'string' && t.text.trim())
        .map(({role, text}) => ({role, text: text.slice(0, 1500)})) : [];
      try {
        const reply = await speak({key, text, history, signal: controller.signal, onEvent: stream ? writeEvent : undefined});
        if (stream) { writeEvent({type: 'done', transcript: reply.transcript, model: reply.model}); res.end(); }
        else send(200, reply);
      } catch (err) {
        if (stream && res.headersSent) { writeEvent({type: 'error', error: err.message}); res.end(); }
        else send(502, {error: err.message});
      }
    } catch { send(400, {error: '无法读取对话请求。'}); }
    finally { active--; }
  };
}
