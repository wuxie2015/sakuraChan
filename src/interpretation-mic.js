class InterpretationMic extends AudioWorkletProcessor {
  packet = new ArrayBuffer(1280);
  samples = new DataView(this.packet);
  length = 0;
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const s of input) {
      this.samples.setInt16(this.length++ * 2, Math.max(-1, Math.min(s, 1)) * 32767, true);
      if (this.length === 640) {
        this.port.postMessage(this.packet, [this.packet]);
        this.packet = new ArrayBuffer(1280);
        this.samples = new DataView(this.packet);
        this.length = 0;
      }
    }
    return true;
  }
}
registerProcessor('interpretation-mic', InterpretationMic);
