import {createVoicePlayback, decodeVoiceChunk} from './dialogue-audio.js';
import {selectExpression} from './dialogue-expression.js';

async function readDialogue(response, onEvent) {
  if (!response.ok) {
    const reply = await response.json();
    throw new Error(reply.error || '语音请求失败。');
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  let finished = false;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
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
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function initDialogue(onSpeech, onExpression) {
  const form = document.querySelector('#chat-form');
  const input = document.querySelector('#message');
  const feed = document.querySelector('#messages');
  const status = document.querySelector('#chat-status');
  const send = document.querySelector('#send');
  const idleStatus = status.textContent;
  const welcome = feed.firstElementChild;
  let history = [], request, player, audioContext, playbackRevision = 0;

  function updateExpression() {
    onExpression?.(player?.reply.expression ?? (request && !request.reply.button ? 'thinking' : 'neutral'));
  }

  function updateButton(reply) {
    const playing = player?.reply === reply;
    reply.button.textContent = playing ? '停止播放' : '播放语音';
    reply.button.disabled = !playing && !reply.complete;
  }

  function stop() {
    playbackRevision++;
    player?.playback.stop();
  }

  function startPlayback(reply) {
    stop();
    const playback = createVoicePlayback(audioContext, Boolean(onExpression), () => {
      player = undefined;
      updateButton(reply);
      onSpeech(false);
      updateExpression();
    });
    player = {reply, playback};
    updateButton(reply);
    onSpeech(true, playback.analyser);
    updateExpression();
    return playback;
  }

  async function replay(reply) {
    if (player?.reply === reply) return stop();
    stop();
    const revision = playbackRevision;
    await audioContext.resume();
    if (revision !== playbackRevision || !reply.button.isConnected) return;
    const playback = startPlayback(reply);
    for (const buffer of reply.buffers) playback.enqueue(buffer);
    playback.finish();
  }

  function scrollToLatest() {
    feed.scrollTop = feed.scrollHeight;
  }

  function addMessage(role, text) {
    const article = document.createElement('article');
    article.className = 'message ' + role;
    const name = document.createElement('span');
    name.className = 'speaker';
    name.textContent = role === 'user' ? '你' : 'Silk';
    const bubble = document.createElement('p');
    bubble.textContent = text;
    article.append(name, bubble);
    feed.append(article);
    scrollToLatest();
    return article;
  }

  function showReply(reply) {
    const answer = addMessage('model', reply.transcript || '语音回复');
    reply.bubble = answer.querySelector('p');
    const button = document.createElement('button');
    button.type = 'button';
    reply.button = button;
    button.onclick = () => replay(reply).catch(() => {
      status.textContent = '浏览器无法播放语音，请检查音频设置。';
    });
    answer.append(button);
    updateButton(reply);
    scrollToLatest();
  }

  function finishReply(reply) {
    if (!reply.button) return;
    reply.complete = true;
    if (player?.reply === reply) player.playback.finish();
    updateButton(reply);
  }

  document.querySelector('#clear').onclick = () => {
    request?.controller.abort();
    request = undefined;
    stop();
    updateExpression();
    history = [];
    feed.replaceChildren(welcome);
    send.disabled = false;
    status.textContent = idleStatus;
    input.focus();
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || request) return;
    stop();
    const controller = new AbortController();
    const reply = {buffers: [], transcript: '', expression: 'neutral', complete: false};
    const turn = {controller, reply};
    request = turn;
    updateExpression();
    send.disabled = true;
    input.value = '';
    const userMessage = addMessage('user', text);
    status.textContent = 'Silk 正在准备语音…';
    try {
      audioContext ??= new AudioContext();
      void audioContext.resume().catch(() => {});
      const response = await fetch('/api/dialogue', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/x-ndjson'},
        body: JSON.stringify({text, history: history.slice(-12)}),
        signal: controller.signal,
      });
      await readDialogue(response, event => {
        if (request !== turn) return;
        if (event.type === 'audio') {
          const buffer = decodeVoiceChunk(audioContext, event.pcm);
          reply.buffers.push(buffer);
          if (!reply.button) {
            showReply(reply);
            if (audioContext.state === 'running') startPlayback(reply);
            else updateExpression();
            status.textContent = 'Silk 正在回复…';
          }
          if (player?.reply === reply) player.playback.enqueue(buffer);
        } else {
          reply.transcript = event.type === 'done' ? event.transcript : reply.transcript + event.text;
          reply.expression = event.type === 'done'
            ? selectExpression(text, reply.transcript)
            : selectExpression('', reply.transcript);
          if (reply.bubble) {
            reply.bubble.textContent = reply.transcript || '语音回复';
            scrollToLatest();
          }
          if (player?.reply === reply) updateExpression();
        }
      });
      if (request !== turn) return;
      history.push({role: 'user', text}, {role: 'model', text: reply.transcript || '（已用语音回复）'});
      history = history.slice(-12);
      status.textContent = idleStatus;
    } catch (error) {
      if (request !== turn) return;
      if (!reply.button) {
        userMessage.remove();
        if (!input.value) input.value = text;
      }
      status.textContent = error.message;
    } finally {
      if (request === turn) {
        request = undefined;
        finishReply(reply);
        updateExpression();
        send.disabled = false;
        input.focus();
      }
    }
  };
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
}
