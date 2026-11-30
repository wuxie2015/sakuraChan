import {createFaceLayer} from './avatar-expression.js';

const phoneAtEar = 6;
const clips = {
  turn: {frames: 8, interval: 170},
  run: {frames: 6, interval: 88},
  phone: {frames: phoneAtEar + 1},
};

export function initAvatarActions(stage, portrait) {
  const controls = document.createElement('div');
  controls.className = 'avatar-actions';
  controls.setAttribute('aria-label', 'Silk 的动作');
  const buttons = {};
  for (const [id, label] of Object.entries({turn: '转身', run: '跑步', phone: '模拟来电', reset: '还原'})) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    buttons[id] = button;
    controls.append(button);
  }
  const status = document.createElement('p');
  status.className = 'action-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  const sprite = new Image();
  sprite.className = 'silk-sprite action-sprite';
  sprite.hidden = true;
  sprite.alt = '';
  stage.append(sprite, controls, status);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const resources = new Map();
  const drawFace = createFaceLayer(stage);
  let expression = 'neutral', phoneFace, analyser, samples, faceFrame, opening = 0;
  let revision = 0, current = 'portrait', started = 0, update, shown = -1;
  let ringContext, ringTimer, ringNotes = [];

  function refreshFace() {
    const pose = current === 'connected' ? 'phone' : 'portrait';
    const image = pose === 'phone' ? phoneFace : current === 'portrait' ? portrait : null;
    drawFace(image, pose, expression, reduced.matches ? 0 : Math.round(opening * 10) / 10);
  }

  function followAudio() {
    analyser.getFloatTimeDomainData(samples);
    const meanSquare = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
    const target = Math.min(1, Math.max(0, (Math.sqrt(meanSquare) - .018) * 5));
    opening += (target - opening) * .55;
    refreshFace();
    faceFrame = requestAnimationFrame(followAudio);
  }

  portrait.addEventListener('load', refreshFace);
  reduced.addEventListener('change', refreshFace);

  function tell(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function stopRinging() {
    clearInterval(ringTimer);
    ringTimer = undefined;
    for (const note of ringNotes) {
      try { note.stop(); } catch {}
    }
    ringNotes = [];
  }

  function ring() {
    stopRinging();
    try {
      ringContext ??= new AudioContext();
      void ringContext.resume().catch(() => {});
      const sound = () => {
        const now = ringContext.currentTime;
        for (const delay of [0, .29]) {
          const at = now + delay;
          const note = ringContext.createOscillator();
          const volume = ringContext.createGain();
          note.frequency.value = 523;
          volume.gain.setValueAtTime(0, at);
          volume.gain.linearRampToValueAtTime(.045, at + .022);
          volume.gain.exponentialRampToValueAtTime(.0001, at + .18);
          note.connect(volume).connect(ringContext.destination);
          ringNotes.push(note);
          note.onended = () => {
            note.disconnect();
            volume.disconnect();
            ringNotes = ringNotes.filter(candidate => candidate !== note);
          };
          note.start(at);
          note.stop(at + .19);
        }
      };
      sound();
      ringTimer = setInterval(sound, 2200);
    } catch {
      // The visible incoming-call state is also available in silent browsers.
    }
  }

  function load(name) {
    if (resources.has(name)) return resources.get(name);
    const frames = Array.from({length: clips[name].frames}, (_, index) => {
      const image = new Image();
      const asset = name === 'phone' ? 'answer-v2' : name;
      image.src = '/character/actions/' + asset + '-' + index + '.webp';
      return image;
    });
    const ready = Promise.all(frames.map(image => image.decode()))
      .then(() => frames)
      .catch(error => { resources.delete(name); throw error; });
    resources.set(name, ready);
    return ready;
  }

  function present(frames, index) {
    if (shown === index) return;
    shown = index;
    sprite.src = frames[index].src;
  }

  function change(next) {
    cancelAnimationFrame(update);
    revision++;
    stopRinging();
    current = next;
    shown = -1;
    sprite.style.removeProperty('translate');
    sprite.style.removeProperty('scale');
    buttons.run.textContent = next === 'run' ? '停止跑步' : '跑步';
    buttons.phone.textContent = next === 'ring' ? '接听'
      : next === 'answering' || next === 'connected' ? '挂断' : '模拟来电';
    buttons.turn.setAttribute('aria-pressed', String(next === 'turn'));
    buttons.run.setAttribute('aria-pressed', String(next === 'run'));
    buttons.reset.hidden = next === 'portrait';
    stage.dataset.action = next;
    refreshFace();
    tell('');
    return revision;
  }

  function reset() {
    change('portrait');
    sprite.hidden = true;
    portrait.hidden = false;
  }

  async function start(name, state, animate, first = 0) {
    const token = change(state);
    tell('正在载入动作…');
    try {
      const frames = await load(name);
      if (token !== revision) return;
      tell('');
      present(frames, first);
      portrait.hidden = true;
      sprite.hidden = false;
      sprite.dataset.kind = name;
      sprite.alt = name === 'turn' ? 'Silk 正在全身转身'
        : name === 'run' ? 'Silk 正在跑步' : 'Silk 正在使用手机';
      started = performance.now();
      animate(frames, token);
    } catch {
      if (token !== revision) return;
      reset();
      tell('动作素材加载失败，请重试。');
    }
  }

  function loop(token, step) {
    function frame(now) {
      if (token !== revision) return;
      if (step(Math.max(0, now - started)) !== false) update = requestAnimationFrame(frame);
    }
    update = requestAnimationFrame(frame);
  }

  buttons.turn.onclick = () => start('turn', 'turn', (frames, token) => {
    tell('360° 转身');
    loop(token, elapsed => {
      const frame = Math.floor(elapsed / clips.turn.interval);
      present(frames, frame % frames.length);
      if (frame >= frames.length) {
        change('turned');
        return false;
      }
    });
  });

  buttons.run.onclick = () => {
    if (current === 'run') return reset();
    void start('run', 'run', (frames, token) => loop(token, elapsed => {
      present(frames, Math.floor(elapsed / clips.run.interval) % frames.length);
      if (reduced.matches) return;
      const phase = (elapsed / 2300) % 2;
      const position = phase <= 1 ? phase : 2 - phase;
      sprite.style.translate = ((position - .5) * 34) + '% 0';
      sprite.style.scale = phase <= 1 ? '1 1' : '-1 1';
    }));
  };

  function phoneMovement(from, to, duration, next, message, finish) {
    void start('phone', next, (frames, token) => {
      tell(message);
      if (reduced.matches) {
        finish(frames);
        return;
      }
      loop(token, elapsed => {
        const progress = Math.min(1, elapsed / duration);
        const eased = progress * progress * (3 - 2 * progress);
        present(frames, Math.round(from + (to - from) * eased));
        if (progress === 1) {
          finish(frames);
          return false;
        }
      });
    }, from);
  }

  function connect(frames) {
    phoneFace = frames[phoneAtEar];
    change('connected');
    tell('通话中 · 输入文字对话');
    present(frames, phoneAtEar);
  }

  buttons.phone.onclick = () => {
    if (current === 'connected' || current === 'answering') {
      const from = current === 'connected' ? phoneAtEar : Math.max(0, shown);
      phoneMovement(from, 0, 460, 'ending', '挂断中…', reset);
      return;
    }
    if (current === 'ring') {
      phoneMovement(0, phoneAtEar, 680, 'answering', '接听中…', connect);
      return;
    }
    void start('phone', 'ring', () => tell('模拟来电'));
    ring();
  };
  buttons.reset.onclick = reset;
  reset();

  return {
    setSpeech(_speaking, audioAnalyser) {
      cancelAnimationFrame(faceFrame);
      analyser = audioAnalyser;
      opening = 0;
      if (analyser) {
        samples = new Float32Array(analyser.fftSize);
        followAudio();
      } else {
        refreshFace();
      }
    },
    setExpression(value) {
      expression = value;
      refreshFace();
    },
  };
}
