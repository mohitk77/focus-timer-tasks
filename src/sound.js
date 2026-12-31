let audioCtx = null;
let activeAmbient = null;

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playChime(kind = "focus") {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = kind === "break" ? [523.25, 659.25] : [659.25, 523.25, 783.99];

    notes.forEach((frequency, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(frequency, now + index * 0.14);

      gain.gain.setValueAtTime(0.0001, now + index * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.11, now + index * 0.14 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.14 + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + index * 0.14);
      osc.stop(now + index * 0.14 + 0.6);
    });
  } catch {
    // Audio playback is optional; silently skip when blocked.
  }
}

function createNoiseBuffer(ctx, kind) {
  const bufferSize = ctx.sampleRate * 3;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  if (kind === "brown") {
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 3.2;
    }
    return buffer;
  }

  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function stopAmbientSound() {
  if (!activeAmbient) return;
  try {
    activeAmbient.nodes.forEach((node) => {
      if (typeof node.stop === "function") {
        try {
          node.stop();
        } catch {
          // Ignore already stopped source nodes.
        }
      }
      if (typeof node.disconnect === "function") {
        node.disconnect();
      }
    });
  } catch {
    // Ignore cleanup errors.
  }
  activeAmbient = null;
}

export function setAmbientSound(kind, volumePercent = 40) {
  const safeVolume = Math.max(0, Math.min(100, Number(volumePercent) || 0)) / 100;
  if (!kind || kind === "off") {
    stopAmbientSound();
    return;
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (activeAmbient && activeAmbient.kind === kind) {
      const gainTarget = safeVolume * activeAmbient.baseGain;
      activeAmbient.gain.gain.setTargetAtTime(gainTarget, ctx.currentTime, 0.08);
      return;
    }

    stopAmbientSound();

    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, kind);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    let baseGain = 0.14;
    const nodes = [source, filter, gain];

    if (kind === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 1150;
      filter.Q.value = 0.45;
      baseGain = 0.18;
      source.connect(filter);
      filter.connect(gain);
    } else if (kind === "brown") {
      filter.type = "lowpass";
      filter.frequency.value = 340;
      baseGain = 0.28;
      source.connect(filter);
      filter.connect(gain);
    } else {
      // Gentle cafe hum: warm lowpass noise with slow subtle modulation
      filter.type = "lowpass";
      filter.frequency.value = 620;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = "sine";
      lfo.frequency.value = 0.18;
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      nodes.push(lfo, lfoGain);
      baseGain = 0.16;
      source.connect(filter);
      filter.connect(gain);
    }

    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.setTargetAtTime(safeVolume * baseGain, ctx.currentTime, 0.15);
    gain.connect(ctx.destination);
    source.start();

    activeAmbient = { kind, gain, baseGain, nodes };
  } catch {
    // Web Audio may be blocked until user gesture; fail silently.
  }
}

export function setAmbientVolume(volumePercent = 40) {
  if (!activeAmbient || !audioCtx) return;
  const safeVolume = Math.max(0, Math.min(100, Number(volumePercent) || 0)) / 100;
  try {
    activeAmbient.gain.gain.setTargetAtTime(
      safeVolume * activeAmbient.baseGain,
      audioCtx.currentTime,
      0.08,
    );
  } catch {
    // Ignore audio errors.
  }
}
