import {createVoicePlayback, decodeVoiceChunk} from './dialogue-audio.js';
import {selectExpression} from './dialogue-expression.js';

async function readDialogue(response, onEvent) {
  if (!response.ok) throw new Error((await response.json()).error || '语音请求失败。');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '', finished = false;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      const lines = (pending + value).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === 'error') throw new Error(event.error);
        onEvent(event);
        if (event.type === 'done') finished = true;
      }
    }
    if (!finished) throw new Error('语音连接提前断开，请重试。');
  } catch (err) {
    void reader.cancel().catch(() => {});
    throw err;
  } finally {
    reader.releaseLock();
  }
}

export function initDialogue(onSpeech, onExpression) {
  const $ = s => document.querySelector(s);
  const form = $('#chat-form'), input = $('#message'), feed = $('#messages'), status = $('#chat-status'), send = $('#send');
  const idleStatus = status.textContent, welcome = feed.firstElementChild;
  let history = [], request, player, audioContext, playbackRev = 0;

  const updateExpr = () => onExpression?.(player?.reply.expression ?? (request && !request.reply.button ? 'thinking' : 'neutral'));
  const updateBtn = reply => {
    const playing = player?.reply === reply;
    reply.button.textContent = playing ? '停止播放' : '播放语音';
    reply.button.disabled = !playing && !reply.complete;
  };
  const stop = () => { playbackRev++; player?.playback.stop(); };
  const scroll = () => { feed.scrollTop = feed.scrollHeight; };

  function startPlayback(reply) {
    stop();
    const playback = createVoicePlayback(audioContext, Boolean(onExpression), () => {
      player = undefined; updateBtn(reply); onSpeech(false); updateExpr();
    });
    player = {reply, playback};
    updateBtn(reply); onSpeech(true, playback.analyser); updateExpr();
    return playback;
  }

  async function replay(reply) {
    if (player?.reply === reply) return stop();
    stop();
    const rev = playbackRev;
    await audioContext.resume();
    if (rev !== playbackRev || !reply.button.isConnected) return;
    const pb = startPlayback(reply);
    reply.buffers.forEach(b => pb.enqueue(b));
    pb.finish();
  }

  function addMessage(role, text) {
    const article = document.createElement('article');
    article.className = 'message ' + role;
    const name = document.createElement('span');
    name.className = 'speaker'; name.textContent = role === 'user' ? '你' : 'Silk';
    const p = document.createElement('p');
    p.textContent = text;
    article.append(name, p); feed.append(article); scroll();
    return article;
  }

  function showReply(reply) {
    const answer = addMessage('model', reply.transcript || '语音回复');
    reply.bubble = answer.querySelector('p');
    const btn = reply.button = document.createElement('button');
    btn.type = 'button';
    btn.onclick = () => replay(reply).catch(() => { status.textContent = '浏览器无法播放语音，请检查音频设置。'; });
    answer.append(btn); updateBtn(reply); scroll();
  }

  $('#clear').onclick = () => {
    request?.controller.abort(); request = undefined; stop(); updateExpr();
    history = []; feed.replaceChildren(welcome); send.disabled = false; status.textContent = idleStatus; input.focus();
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || request) return;
    stop();
    const controller = new AbortController();
    const reply = {buffers: [], transcript: '', expression: 'neutral', complete: false};
    const turn = request = {controller, reply};
    updateExpr(); send.disabled = true; input.value = '';
    const userMessage = addMessage('user', text);
    status.textContent = 'Silk 正在准备语音…';
    try {
      audioContext ??= new AudioContext();
      void audioContext.resume().catch(() => {});
      const res = await fetch('/api/dialogue', {
        method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/x-ndjson'},
        body: JSON.stringify({text, history: history.slice(-12)}), signal: controller.signal,
      });
      await readDialogue(res, ev => {
        if (request !== turn) return;
        if (ev.type === 'audio') {
          const buf = decodeVoiceChunk(audioContext, ev.pcm);
          reply.buffers.push(buf);
          if (!reply.button) {
            showReply(reply);
            if (audioContext.state === 'running') startPlayback(reply); else updateExpr();
            status.textContent = 'Silk 正在回复…';
          }
          if (player?.reply === reply) player.playback.enqueue(buf);
        } else {
          reply.transcript = ev.type === 'done' ? ev.transcript : reply.transcript + ev.text;
          reply.expression = selectExpression(ev.type === 'done' ? text : '', reply.transcript);
          if (reply.bubble) { reply.bubble.textContent = reply.transcript || '语音回复'; scroll(); }
          if (player?.reply === reply) updateExpr();
        }
      });
      if (request !== turn) return;
      history = [...history, {role: 'user', text}, {role: 'model', text: reply.transcript || '（已用语音回复）'}].slice(-12);
      status.textContent = idleStatus;
    } catch (err) {
      if (request !== turn) return;
      if (!reply.button) { userMessage.remove(); if (!input.value) input.value = text; }
      status.textContent = err.message;
    } finally {
      if (request === turn) {
        request = undefined;
        if (reply.button) { reply.complete = true; if (player?.reply === reply) player.playback.finish(); updateBtn(reply); }
        updateExpr(); send.disabled = false; input.focus();
      }
    }
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.requestSubmit(); }
  });
}
