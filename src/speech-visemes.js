// Estimate visible vowel shapes from the audio being played, independently of
// transcript delivery. Formants are resonance peaks, not pitch or loudness.
const order = 10;
const spectrumHz = 8000;
const profiles = [
  {f1:850,f2:1450,open:.98,round:0,spread:.18}, // ah
  {f1:540,f2:2250,open:.49,round:0,spread:.81}, // eh
  {f1:330,f2:2850,open:.20,round:0,spread:1},   // ee
  {f1:520,f2:1000,open:.64,round:.87,spread:0}, // oh
  {f1:320,f2:880,open:.27,round:1,spread:0},    // oo
  {f1:515,f2:1590,open:.42,round:.11,spread:.10},
];

const clamp = (value, lo=0, hi=1) => Math.min(hi, Math.max(lo, value));

export function createSpeechVisemes(sampleRate, size) {
  const stride = Math.max(1,Math.round(sampleRate/spectrumHz));
  const rate = sampleRate/stride;
  const count = Math.floor(size/stride);
  const signal = new Float64Array(count);
  const window = signal.map((_,i)=>.54-.46*Math.cos(2*Math.PI*i/(count-1)));
  const correlation = new Float64Array(order+1);
  const lpc = new Float64Array(order+1);
  const previous = new Float64Array(order+1);
  const frequencies = Array.from({length:82}, (_,i)=>190+i*35);
  const basis = frequencies.map(hz=>Array.from({length:order},(_,i)=>{
    const angle = 2*Math.PI*hz/rate*(i+1);
    return [Math.cos(angle),Math.sin(angle)];
  }));
  const spectrum = new Float64Array(frequencies.length);
  const silent = {open:0,round:0,spread:0,energy:0};
  const shape = {...silent};

  return samples => {
    let value = 0, rawEnergy = 0, changes = 0;
    for (let j=0;j<count;j++) {
      let sum=0;
      for(let k=0;k<stride;k++) sum+=samples[j*stride+k];
      const input=sum/stride;
      rawEnergy+=input*input;
      if(j && (input>0)!==(value>0)) changes++;
      // Pre-emphasis prevents the fundamental from dominating the envelope.
      signal[j]=(input-.94*value)*window[j];
      value=input;
    }
    const level=Math.sqrt(rawEnergy/count);
    if(level<.012) return silent;
    const energy=clamp((level-.012)*7.5);
    const voiced=changes/count<.27;
    shape.open=energy*(voiced?.53:.22);
    shape.spread=voiced?0:energy*.19;
    shape.round=0;
    shape.energy=energy;
    if(!voiced) return shape;

    for(let lag=0;lag<=order;lag++){
      let cross=0;
      for(let j=lag;j<count;j++) cross+=signal[j]*signal[j-lag];
      correlation[lag]=cross;
    }
    let error=correlation[0]*1.001;
    if(error<1e-8) return shape;
    lpc.fill(0);
    lpc[0]=1;
    for(let i=1;i<=order;i++){
      let residual=correlation[i];
      for(let j=1;j<i;j++) residual+=lpc[j]*correlation[i-j];
      const reflection=clamp(-residual/error,-.99,.99);
      previous.set(lpc);
      for(let j=1;j<i;j++) lpc[j]=previous[j]+reflection*previous[i-j];
      lpc[i]=reflection;
      error*=1-reflection*reflection;
    }
    for(let bin=0;bin<basis.length;bin++){
      let real=1, imaginary=0;
      for(let i=1;i<=order;i++){
        real+=lpc[i]*basis[bin][i-1][0];
        imaginary+=lpc[i]*basis[bin][i-1][1];
      }
      spectrum[bin]=1/(real*real+imaginary*imaginary);
    }
    let f1=0,f2=0,firstPeak=0;
    for(let i=1;i<spectrum.length-1;i++){
      if(spectrum[i]<spectrum[i-1] || spectrum[i]<=spectrum[i+1]) continue;
      const hz=frequencies[i];
      if(!f1 && hz<=1100){f1=hz;firstPeak=spectrum[i];continue;}
      if(f1 && hz>Math.max(690,f1+260) && spectrum[i]>.04*firstPeak){f2=hz;break;}
    }
    if(!f2) return shape;
    let best=Infinity, runnerUp=Infinity, vowel, neighbour;
    for(const profile of profiles){
      const distance=((f1-profile.f1)/225)**2+((f2-profile.f2)/490)**2;
      if(distance<best){runnerUp=best;neighbour=vowel;best=distance;vowel=profile;}
      else if(distance<runnerUp){runnerUp=distance;neighbour=profile;}
    }
    const mix=.35*Math.exp(-.75*(runnerUp-best));
    const projection=(field)=>vowel[field]+mix*(neighbour[field]-vowel[field]);
    const jaw=.58+.42*energy;
    shape.open=jaw*projection('open');
    shape.round=jaw*projection('round');
    shape.spread=jaw*projection('spread');
    return shape;
  };
}
