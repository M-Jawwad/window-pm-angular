/**
 * Audio Processor Worklet
 * 
 * Processes audio in real-time and sends chunks to the main thread
 * for streaming to the parent window for transcription.
 */
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.isProcessing = true;

    // Handle messages from the main thread
    this.port.onmessage = (event) => {
      if (event.data.type === 'STOP') {
        this.isProcessing = false;
      }
    };
  }

  process(inputs, outputs, parameters) {
    if (!this.isProcessing) {
      return false;
    }

    const input = inputs[0];
    if (input && input.length > 0) {
      const inputData = input[0]; // First channel

      if (inputData && inputData.length > 0) {
        // Convert Float32Array to Int16Array for smaller size
        const int16Data = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          const s = Math.max(-1, Math.min(1, inputData[i]));
          int16Data[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }

        // Send audio chunk to main thread (128 samples per WebAudio render quantum)
        this.port.postMessage(
          {
            type: 'AUDIO_CHUNK',
            audioData: int16Data.buffer,
          },
          [int16Data.buffer]
        );
      }
    }

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);

