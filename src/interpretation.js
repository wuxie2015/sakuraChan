import micProcessor from './interpretation-mic.js?url&no-inline';
import {createVoicePlayback, decodeVoiceChunk} from './dialogue-audio.js';

export function initInterpretation(onSpeech) {
  const $ = s => document.querySelector(s);
  const panel = $('#interpretation'), button = $('#interpret-toggle'), status = $('#interpret-status'), caption = $('#interpret-caption');
  const emptyCaption = caption.textContent;
  let session;

  function releaseMic(cur) {
    if (cur.capture) {
      cur.capture.port.onmessage = null; cur.capture.port.close();
      cur.capture.disconnect(); cur.source.disconnect(); cur.capture = null;
    }
    cur.stream?.getTracks().forEach(t => t.stop());
    if (cur.mic.state !== 'closed') void cur.mic.close().catch(() => {});
  }

  function reset(cur, message) {
    if (session !== cur) return;
    session = undefined;
    releaseMic(cur);
    cur.socket?.close();
    cur.playback?.stop();
    if (cur.output.state !== 'closed') void cur.output.close().catch(() => {});
    onSpeech(false);
    button.disabled = false; button.textContent = '开始同传'; status.textContent = message;
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      status.textContent = '当前浏览器无法使用麦克风。请在本机浏览器打开 Silk 或使用 HTTPS。';
      return;
    }
    let output, mic;
    try { output = new AudioContext(); mic = new AudioContext({sampleRate: 16000}); }
    catch { void output?.close().catch(() => {}); status.textContent = '当前设备无法启动麦克风音频处理。'; return; }

    const cur = session = {mic, output, phase: 'connecting'};
    let transcript = '';
    caption.textContent = emptyCaption; button.textContent = '取消'; status.textContent = '正在请求麦克风权限…';

    try {
      await Promise.all([output.resume(), mic.resume()]);
      if (session !== cur) return;
      const stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true}});
      if (session !== cur) return void stream.getTracks().forEach(t => t.stop());
      cur.stream = stream;
      stream.getAudioTracks()[0].addEventListener('ended', () => { if (cur.phase !== 'draining') reset(cur, '麦克风已断开。'); }, {once: true});
      await mic.audioWorklet.addModule(micProcessor);
      if (session !== cur) return;
      status.textContent = '正在连接同传…';
      const url = new URL('/api/interpretation', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = cur.socket = new WebSocket(url);

      socket.onmessage = ({data}) => {
        if (session !== cur) return;
        try {
          const ev = JSON.parse(data);
          if (ev.type === 'ready') {
            cur.source = mic.createMediaStreamSource(stream);
            cur.capture = new AudioWorkletNode(mic, 'interpretation-mic', {channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0});
            cur.capture.port.onmessage = ({data: pcm}) => {
              if (socket.readyState !== WebSocket.OPEN) return;
              if (socket.bufferedAmount > 128_000) return reset(cur, '上传音频积压，请检查网络后重试。');
              socket.send(pcm);
            };
            cur.source.connect(cur.capture);
            cur.phase = 'listening'; button.textContent = '结束同传'; status.textContent = '正在收听日语，中文译音将实时播放。';
          } else if (ev.type === 'audio') {
            if (!cur.playback) {
              cur.playback = createVoicePlayback(output, true, () => { cur.playback = null; reset(cur, '同传已结束。'); });
              onSpeech(true, cur.playback.analyser);
            }
            cur.playback.enqueue(decodeVoiceChunk(output, ev.pcm));
          } else if (ev.type === 'transcript') {
            transcript = (transcript + ev.text).slice(-4000);
            caption.textContent = transcript;
            caption.parentElement.scrollTop = caption.parentElement.scrollHeight;
          } else if (ev.type === 'done') {
            cur.phase = 'done';
            if (cur.playback) cur.playback.finish(); else reset(cur, '同传已结束。');
          } else if (ev.type === 'error') reset(cur, ev.error);
        } catch { reset(cur, '无法处理同传音频，请重试。'); }
      };
      socket.onclose = () => { if (cur.phase !== 'done') reset(cur, '同传连接已断开，请重试。'); };
      socket.onerror = () => reset(cur, '无法连接同传，请检查 Silk 服务是否正在运行。');
    } catch (err) {
      reset(cur, err.name === 'NotAllowedError' ? '请允许麦克风访问后重试。'
        : err.name === 'NotFoundError' ? '找不到麦克风。' : '无法启动麦克风，请检查设备后重试。');
    }
  }

  button.onclick = () => {
    if (!session) void start();
    else if (session.phase === 'connecting') reset(session, '同传已取消。');
    else if (session.phase === 'listening') {
      releaseMic(session); session.phase = 'draining';
      status.textContent = '麦克风已关闭，正在播放剩余译音…'; button.textContent = '结束中…'; button.disabled = true;
      if (session.socket.readyState === WebSocket.OPEN) session.socket.send('stop');
      else reset(session, '同传连接已断开。');
    }
  };
  window.addEventListener('pagehide', () => { if (session) reset(session, '同传已结束。'); });
  panel.hidden = false;
}
