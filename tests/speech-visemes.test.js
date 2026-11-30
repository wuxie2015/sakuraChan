import assert from 'node:assert/strict';
import test from 'node:test';
import {createSpeechVisemes} from '../src/speech-visemes.js';

function vowel(rate,size,f1,f2){
  // A harmonic source with two known vocal-tract resonances and one
  // higher resonance. Normalizing RMS removes volume as a cue.
  const samples=Float32Array.from({length:size},(_,i)=>{
    let value=0;
    for(let harmonic=1;harmonic<=24;harmonic++){
      const hz=harmonic*175;
      const gain=Math.exp(-(((hz-f1)/95)**2))+.63*Math.exp(-(((hz-f2)/140)**2))
        +.17*Math.exp(-(((hz-3050)/145)**2));
      value+=gain*Math.sin(2*Math.PI*hz*i/rate+.7*harmonic);
    }
    return value;
  });
  const level=Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/size);
  return samples.map(x=>x*.12/level);
}

for(const rate of [44100,48000]) {
  test(`same-level vowels open, spread and round the lips at ${rate} Hz`,()=>{
    const size=2048, sample=createSpeechVisemes(rate,size);
    const open={...sample(vowel(rate,size,850,1450))};
    const spread={...sample(vowel(rate,size,330,2850))};
    const round={...sample(vowel(rate,size,350,900))};
    assert.ok(open.open>spread.open+.25);
    assert.ok(spread.spread>.50 && spread.round<.16);
    assert.ok(round.round>.60 && round.spread<.16);
    assert.deepEqual(sample(new Float32Array(size)),{open:0,round:0,spread:0,energy:0});
  });
}
