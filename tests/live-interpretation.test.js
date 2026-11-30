import {EventEmitter, once} from 'node:events';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {relayInterpretation, translationModel} from '../server/live-interpretation.js';

test('relays microphone frames and streams Mandarin audio before the session closes', async () => {
  const client = new EventEmitter();
  const output = [];
  let upstream;
  client.readyState = 1;
  client.send = raw => output.push(JSON.parse(raw));
  client.close = () => {
    client.readyState = 3;
    client.emit('close');
  };

  class MockTranslation extends EventTarget {
    readyState = 1;
    sent = [];
    constructor() {
      super();
      upstream = this;
    }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; }
    packet(message) {
      this.dispatchEvent(new MessageEvent('message', {data: JSON.stringify(message)}));
    }
  }

  relayInterpretation(client, 'fixture-key', MockTranslation);
  upstream.dispatchEvent(new Event('open'));
  assert.equal(upstream.sent[0].setup.model, 'models/' + translationModel);
  assert.equal(upstream.sent[0].setup.generationConfig.translationConfig.targetLanguageCode, 'zh-Hans');
  upstream.packet({setupComplete: {}});
  const frame = Buffer.alloc(1280);
  client.emit('message', frame, true);
  assert.deepEqual(upstream.sent[1].realtimeInput.audio, {
    mimeType: 'audio/pcm;rate=16000', data: frame.toString('base64'),
  });
  upstream.packet({serverContent: {
    outputTranscription: {text: '明天见。'},
    modelTurn: {parts: [{inlineData: {mimeType: 'audio/pcm;rate=24000', data: 'AQACAA=='}}]},
  }});
  assert.deepEqual(output, [
    {type: 'ready'}, {type: 'transcript', text: '明天见。'}, {type: 'audio', pcm: 'AQACAA=='},
  ]);
  assert.equal(client.readyState, 1);

  client.emit('message', Buffer.from('stop'), false);
  client.emit('message', frame, true);
  assert.equal(upstream.sent.length, 3);
  assert.deepEqual(upstream.sent[2], {realtimeInput: {audioStreamEnd: true}});
  const closed = once(client, 'close');
  upstream.dispatchEvent(Object.assign(new Event('close'), {code: 1000}));
  await closed;
  assert.deepEqual(output.at(-1), {type: 'done'});
  assert.equal(upstream.readyState, 3);
});
