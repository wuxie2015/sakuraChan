import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dialogueMiddleware, model, speakWithGemini} from '../server/gemini-live.js';

class MockLive extends EventTarget {
  readyState = 0;
  sent = [];
  static instance;
  constructor(url) {
    super();
    assert.equal(url.hostname, 'generativelanguage.googleapis.com');
    assert.equal(url.searchParams.get('key'), 'test-key');
    MockLive.instance = this;
    queueMicrotask(() => {
      this.readyState = 1;
      this.dispatchEvent(new Event('open'));
    });
  }
  packet(value) {
    this.dispatchEvent(new MessageEvent('message', {data: Buffer.from(JSON.stringify(value))}));
  }
  send(raw) {
    const packet = JSON.parse(raw);
    this.sent.push(packet);
    if (packet.setup) queueMicrotask(() => this.packet({setupComplete: {}}));
    if (packet.realtimeInput?.text) queueMicrotask(() => {
      this.packet({serverContent: {
        modelTurn: {parts: [{inlineData: {mimeType: 'audio/pcm;rate=24000',
          data: Buffer.alloc(640, 20).toString('base64')}}]},
        outputTranscription: {text: '你好'},
      }});
      this.packet({serverContent: {outputTranscription: {text: '，很高兴认识你。'}, turnComplete: true}});
    });
  }
  close() { this.readyState = 3; }
}

test('Live setup, context and text produce a playable 24 kHz WAV plus transcript', async () => {
  const history = [{role: 'user', text: '我叫小林'}, {role: 'model', text: '小林你好'}];
  const result = await speakWithGemini({key: 'test-key', history, text: '继续聊', Socket: MockLive});
  const [setup, previous, current] = MockLive.instance.sent;
  assert.equal(setup.setup.model, 'models/' + model);
  assert.deepEqual(setup.setup.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(setup.setup.historyConfig.initialHistoryInClientContent, true);
  assert.equal(previous.clientContent.turnComplete, true);
  assert.equal(previous.clientContent.turns[1].parts[0].text, '小林你好');
  assert.equal(current.realtimeInput.text, '继续聊');
  assert.equal(result.transcript, '你好，很高兴认识你。');
  const audio = Buffer.from(result.audio, 'base64');
  assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
  assert.equal(audio.readUInt32LE(24), 24000);
  assert.equal(audio.readUInt32LE(40), 640);
  assert.equal(audio.at(-1), 20);
  assert.equal(MockLive.instance.readyState, 3);
});

test('middleware rejects cross-origin requests and reports a missing key', async () => {
  const handler = dialogueMiddleware('');
  async function request(origin) {
    const req = {
      url: '/api/dialogue', method: 'POST',
      headers: {host: '127.0.0.1:5173', origin, 'content-type': 'application/json'},
    };
    const result = {};
    await handler(req, {
      setHeader() {},
      writeHead(status) { result.status = status; },
      end(body) { result.body = JSON.parse(body); },
    }, () => assert.fail('Dialogue request fell through to Vite'));
    return result;
  }
  assert.equal((await request('http://example.test')).status, 403);
  const response = await request('http://127.0.0.1:5173');
  assert.equal(response.status, 503);
  assert.match(response.body.error, /GEMINI_API_KEY/);
});

test('streaming publishes audio before completion and preserves an error after partial audio', async () => {
  for (const interrupted of [false, true]) {
    const events = [];
    const response = {
      setHeader() {},
      once() {},
      writeHead(status) { this.status = status; this.headersSent = true; },
      write(line) { events.push(JSON.parse(line)); },
      end() { this.ended = true; },
    };
    let complete;
    let audioSent;
    const published = new Promise(resolve => { audioSent = resolve; });
    const handler = dialogueMiddleware('test-key', async ({onEvent}) => {
      onEvent({type: 'audio', pcm: 'AQACAA=='});
      audioSent();
      await new Promise(resolve => { complete = resolve; });
      if (interrupted) throw new Error('音频连接中断');
      return {transcript: '你好', model};
    });
    const pending = handler({
      url: '/api/dialogue', method: 'POST',
      headers: {'content-type': 'application/json', accept: 'application/x-ndjson'},
      async *iterator() { yield Buffer.from('{"text":"你好"}'); },
    }, response, () => assert.fail('Dialogue request fell through to Vite'));
    await published;
    assert.equal(response.status, 200);
    assert.equal(response.ended, undefined);
    assert.deepEqual(events, [{type: 'audio', pcm: 'AQACAA=='}]);
    complete();
    await pending;
    assert.equal(response.ended, true);
    assert.deepEqual(events[1], interrupted
      ? {type: 'error', error: '音频连接中断'}
      : {type: 'done', transcript: '你好', model});
  }
});
