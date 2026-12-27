/**
 * Encodes mono Float32Array samples at `nativeRate` into a 16kHz 16-bit PCM WAV base64 string.
 */
function encodePcm16WavBase64(merged: Float32Array, nativeRate: number): { base64: string; peak: number } {
  let peak = 0;
  for (let i = 0; i < merged.length; i++) {
    const a = Math.abs(merged[i]);
    if (a > peak) peak = a;
  }

  const targetRate = 16000;
  const ratio = nativeRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const pcm16 = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, merged[idx]));
    pcm16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }

  const dataSize = pcm16.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const bytes = new Uint8Array(buffer);
  bytes.set(new Uint8Array(pcm16.buffer), 44);

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return { base64: btoa(binary), peak };
}

/**
 * Records a short mono 16kHz 16-bit PCM WAV clip from the browser microphone.
 * Uses MediaRecorder + AudioContext.decodeAudioData so Chrome never drops audio due to
 * suspended ScriptProcessorNode or loopback echo-cancellation.
 */
export async function recordPcm16WavBase64(durationMs = 3500, deviceId?: string): Promise<{ base64: string; peak: number }> {
  const audioConstraint: MediaTrackConstraints | boolean = deviceId
    ? { deviceId: { exact: deviceId } }
    : true;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });

  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  try {
    if (typeof MediaRecorder !== 'undefined') {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const blobs: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) blobs.push(e.data);
      };

      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start(250);
      await new Promise((resolve) => setTimeout(resolve, durationMs));
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;

      const fullBlob = new Blob(blobs, { type: recorder.mimeType || 'audio/webm' });
      const arrayBuf = await fullBlob.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        // Mix all channels to mono so 2-channel USB speakerphones (e.g. Anker PowerConf) never drop audio
        const numCh = decoded.numberOfChannels || 1;
        const len = decoded.length;
        const channel = new Float32Array(len);
        for (let ch = 0; ch < numCh; ch++) {
          const data = decoded.getChannelData(ch);
          for (let i = 0; i < len; i++) channel[i] += data[i] / numCh;
        }
        const { base64, peak } = encodePcm16WavBase64(channel, decoded.sampleRate);
        if (peak < 0.0005) {
          throw new Error('No microphone signal detected — try selecting Anker PowerConf S330 in the Mic dropdown.');
        }
        return { base64, peak };
      } finally {
        await ctx.close().catch(() => {});
      }
    }

    // Fallback: ScriptProcessor with explicit ctx.resume() and muted GainNode
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    const chunks: Float32Array[] = [];

    processor.onaudioprocess = (e) => {
      chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    await new Promise((resolve) => setTimeout(resolve, durationMs));

    processor.disconnect();
    source.disconnect();
    silentGain.disconnect();
    const nativeRate = ctx.sampleRate || 48000;
    await ctx.close().catch(() => {});

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const { base64, peak } = encodePcm16WavBase64(merged, nativeRate);
    if (peak < 0.0005) {
      throw new Error('No microphone signal detected — try selecting Anker PowerConf S330 in the Mic dropdown.');
    }
    return { base64, peak };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
