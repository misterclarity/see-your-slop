// Runs on the audio thread while the page listens to the microphone. It hands the samples to the
// page in pieces of 2,048 and plays nothing. The page works out the notes (sound.js).
class Listen extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Float32Array(2048); this.filled = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.piece[this.filled++] = channel[i];
        if (this.filled === this.piece.length) {
          this.port.postMessage(this.piece, [this.piece.buffer]);
          this.piece = new Float32Array(2048); this.filled = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("listen", Listen);
