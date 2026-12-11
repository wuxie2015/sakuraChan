const SAMPLE_RATE = 24000;

export function decodeVoiceChunk(context, pcm) {
  const bytes = typeof pcm === 'string'
    ? Uint8Array.from(atob(pcm), c => c.charCodeAt(0)).buffer
    : pcm;
  const view = new DataView(bytes);
  const buffer = context.createBuffer(1, bytes.byteLength / 2, SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
  return buffer;
}

export function createVoicePlayback(context, analyse, onEnd, {leadTime = 0.12} = {}) {
  const analyser = analyse ? context.createAnalyser() : null;
  if (analyser) { analyser.fftSize = 512; analyser.connect(context.destination); }
  const sources = new Set();
  let nextStart = 0, complete = false;
  const dispose = () => { analyser?.disconnect(); onEnd(); };

  return {
    analyser,
    enqueue(buffer) {
      const src = context.createBufferSource();
      src.buffer = buffer;
      src.connect(analyser ?? context.destination);
      sources.add(src);
      src.onended = () => {
        src.disconnect();
        sources.delete(src);
        if (complete && !sources.size) dispose();
      };
      if (nextStart <= context.currentTime) nextStart = context.currentTime + leadTime;
      src.start(nextStart);
      nextStart += buffer.duration;
    },
    finish() { complete = true; if (!sources.size) dispose(); },
    stop() {
      for (const s of sources) { s.onended = null; s.stop(); s.disconnect(); }
      sources.clear();
      dispose();
    },
  };
}
