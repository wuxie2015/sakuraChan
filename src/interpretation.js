import micProcessor from './interpretation-mic.js?url&no-inline';
import {createVoicePlayback, decodeVoiceChunk} from './dialogue-audio.js';

export function initInterpretation(onSpeech) {
  const panel = document.querySelector('#interpretation');
  const button = document.querySelector('#interpret-toggle');
  const status = document.querySelector('#interpret-status');
  const caption = document.querySelector('#interpret-caption');
  const emptyCaption = caption.textContent;
  let session;

  function releaseMic(current) {
    if (current.capture) {
      current.capture.port.onmessage = null;
      current.capture.port.close();
      current.capture.disconnect();
      current.source.disconnect();
      current.capture = null;
    }
    current.stream?.getTracks().forEach(track => track.stop());
    if (current.mic.state !== 'closed') void current.mic.close().catch(() => {});
  }

  function reset(current, message) {
    if (session !== current) return;
    session = undefined;
    releaseMic(current);
    current.socket?.close();
    current.playback?.stop();
    if (current.output.state !== 'closed') void current.output.close().catch(() => {});
    onSpeech(false);
    button.disabled = false;
    button.textContent = '开始同传';
    status.textContent = message;
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      status.textContent = '当前浏览器无法使用麦克风。请在本机浏览器打开 Silk 或使用 HTTPS。';
      return;
    }
    let output, mic;
    try {
      output = new AudioContext();
      mic = new AudioContext({sampleRate: 16000});
    } catch {
      void output?.close().catch(() => {});
      status.textContent = '当前设备无法启动麦克风音频处理。';
      return;
    }
    const current = {mic, output, phase: 'connecting'};
    session = current;
    let transcript = '';
    caption.textContent = emptyCaption;
    button.textContent = '取消';
    status.textContent = '正在请求麦克风权限…';

    try {
      await Promise.all([output.resume(), mic.resume()]);
      if (session !== current) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true},
      });
      if (session !== current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      current.stream = stream;
      const track = stream.getAudioTracks()[0];
      track.addEventListener('ended', () => {
        if (current.phase !== 'draining') reset(current, '麦克风已断开。');
      }, {once: true});
      await mic.audioWorklet.addModule(micProcessor);
      if (session !== current) return;
      status.textContent = '正在连接同传…';
      const url = new URL('/api/interpretation', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url);
      current.socket = socket;
      socket.onmessage = ({data}) => {
        if (session !== current) return;
        try {
          const event = JSON.parse(data);
          if (event.type === 'ready') {
            current.source = mic.createMediaStreamSource(stream);
            current.capture = new AudioWorkletNode(mic, 'interpretation-mic', {
              channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0,
            });
            current.capture.port.onmessage = ({data: pcm}) => {
              if (socket.readyState !== WebSocket.OPEN) return;
              if (socket.bufferedAmount > 128_000) {
                reset(current, '上传音频积压，请检查网络后重试。');
                return;
              }
              socket.send(pcm);
            };
            current.source.connect(current.capture);
            current.phase = 'listening';
            button.textContent = '结束同传';
            status.textContent = '正在收听日语，中文译音将实时播放。';
          } else if (event.type === 'audio') {
            if (!current.playback) {
              current.playback = createVoicePlayback(output, true, () => {
                current.playback = null;
                reset(current, '同传已结束。');
              });
              onSpeech(true, current.playback.analyser);
            }
            current.playback.enqueue(decodeVoiceChunk(output, event.pcm));
          } else if (event.type === 'transcript') {
            transcript = (transcript + event.text).slice(-4000);
            caption.textContent = transcript;
            caption.parentElement.scrollTop = caption.parentElement.scrollHeight;
          } else if (event.type === 'done') {
            current.phase = 'done';
            if (current.playback) current.playback.finish();
            else reset(current, '同传已结束。');
          } else if (event.type === 'error') {
            reset(current, event.error);
          }
        } catch {
          reset(current, '无法处理同传音频，请重试。');
        }
      };
      socket.onclose = () => {
        if (current.phase !== 'done') reset(current, '同传连接已断开，请重试。');
      };
      socket.onerror = () => reset(current, '无法连接同传，请检查 Silk 服务是否正在运行。');
    } catch (error) {
      reset(current, error.name === 'NotAllowedError' ? '请允许麦克风访问后重试。'
        : error.name === 'NotFoundError' ? '找不到麦克风。' : '无法启动麦克风，请检查设备后重试。');
    }
  }

  button.onclick = () => {
    if (!session) {
      void start();
    } else if (session.phase === 'connecting') {
      reset(session, '同传已取消。');
    } else if (session.phase === 'listening') {
      releaseMic(session);
      session.phase = 'draining';
      status.textContent = '麦克风已关闭，正在播放剩余译音…';
      button.textContent = '结束中…';
      button.disabled = true;
      if (session.socket.readyState === WebSocket.OPEN) session.socket.send('stop');
      else reset(session, '同传连接已断开。');
    }
  };
  window.addEventListener('pagehide', () => {
    if (session) reset(session, '同传已结束。');
  });
  panel.hidden = false;
}
