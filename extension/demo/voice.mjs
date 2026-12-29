// Builds the sound track: voice lines trimmed, placed and boosted, music underneath, limited, AAC encoded.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { composeMusic } from "./music.mjs";

// How far the music sits below full volume, in dB: while you speak, and in the gaps.
const UNDER_VOICE = -31, BETWEEN = -21;

export async function buildVoice(page, rows, total, dir, outBase) {
  await page.addScriptTag({ content: `window.composeMusic = ${composeMusic}` });
  const clips = rows.map((r) => ({ at: r.from + r.lead, data: readFileSync(path.join(dir, r.voice)).toString("base64") }));
  const result = await page.evaluate(async ({ clips, total, cuts, under, between }) => {
    const rate = 48000, mix = new Float32Array(Math.round(total * rate)), spoken = [];
    for (const clip of clips) {
      const bytes = Uint8Array.from(atob(clip.data), (c) => c.charCodeAt(0));
      const source = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
      const off = new OfflineAudioContext(1, source.length, rate);
      const node = off.createBufferSource(), high = off.createBiquadFilter();
      node.buffer = source; high.type = "highpass"; high.frequency.value = 75;
      node.connect(high).connect(off.destination); node.start();
      const x = (await off.startRendering()).getChannelData(0);
      const n = 960, rms = [];
      for (let i = 0; i + n <= x.length; i += n) rms.push(Math.sqrt(x.subarray(i, i + n).reduce((e, v) => e + v * v, 0) / n));
      const sorted = [...rms].sort((a, b) => a - b), q = (p) => sorted[Math.floor(p * (sorted.length - 1))];
      const gate = Math.max(q(0.95) * 0.08, q(0.1) * 3);
      const from = Math.max(0, rms.findIndex((v) => v > gate) * n - 0.12 * rate);
      const to = Math.min(x.length, (rms.findLastIndex((v) => v > gate) + 1) * n + 0.25 * rate);
      const gain = 10 ** (-17 / 20) / q(0.8); // every line ends up equally loud
      const start = Math.round((clip.at - 0.12) * rate), fade = 0.02 * rate;
      for (let i = 0; i < to - from && start + i < mix.length; i++) {
        const edge = Math.min(1, i / fade, (to - from - i) / fade);
        mix[start + i] += x[from + i] * gain * edge;
      }
      spoken.push([clip.at, clip.at + (to - from) / rate - 0.37]);
    }
    // Music: brought to a known loudness, then dipped smoothly whenever the voice is speaking.
    const music = await window.composeMusic({ cuts, total, rate });
    let energy = 0;
    for (const ch of music) for (const v of ch) energy += v * v;
    const level = 1 / Math.sqrt(energy / (mix.length * 2));
    const gap = 10 ** (between / 20), low = 10 ** (under / 20), outroAt = cuts.at(-1);
    const stereo = [new Float32Array(mix.length), new Float32Array(mix.length)];
    let line = 0;
    for (let i = 0; i < mix.length; i++) {
      const t = i / rate;
      while (line < spoken.length - 1 && t > spoken[line][1] + 0.6) line++;
      const [from, to] = spoken[line];
      const near = Math.max(0, Math.min(1, (t - from + 0.5) / 0.4, (to + 0.6 - t) / 0.5)); // 1 while speaking
      const fade = Math.min(1, t / 1.2, (total - t) / 2.2);
      const lift = t > outroAt && near === 0 ? 1.25 : 1;
      const gain = level * fade * lift * gap * (low / gap) ** near;
      for (let c = 0; c < 2; c++) stereo[c][i] = mix[i] + music[c][i] * gain;
    }
    // Limiter: lower the volume smoothly around any peak above -1 dB.
    const ceiling = 10 ** (-1 / 20), need = new Float32Array(mix.length);
    for (let i = 0; i < mix.length; i++) need[i] = Math.min(1, ceiling / (Math.max(Math.abs(stereo[0][i]), Math.abs(stereo[1][i])) || 1e-9));
    const release = Math.exp(-1 / (0.08 * rate)), attack = Math.exp(-1 / (0.003 * rate));
    for (let i = 1, g = 1; i < mix.length; i++) need[i] = g = Math.min(need[i], 1 - (1 - g) * release);
    for (let i = mix.length - 2, g = 1; i >= 0; i--) need[i] = g = Math.min(need[i], 1 - (1 - g) * attack);
    let peak = 0;
    for (const ch of stereo) for (let i = 0; i < ch.length; i++) {
      ch[i] = Math.max(-ceiling, Math.min(ceiling, ch[i] * need[i])); peak = Math.max(peak, Math.abs(ch[i]));
    }

    const frames = [];
    let description;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); frames.push(d);
        if (meta.decoderConfig?.description) description = Array.from(new Uint8Array(meta.decoderConfig.description));
      },
      error: (e) => { throw e; },
    });
    encoder.configure({ codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 2, bitrate: 192000 });
    for (let i = 0; i < mix.length; i += 4800) {
      const part = stereo[0].subarray(i, i + 4800), planar = new Float32Array(part.length * 2);
      planar.set(part); planar.set(stereo[1].subarray(i, i + 4800), part.length);
      encoder.encode(new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: part.length,
        numberOfChannels: 2, timestamp: Math.round((i / rate) * 1e6), data: planar }));
    }
    await encoder.flush();
    const blob = new Blob(frames);
    const data = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.readAsDataURL(blob); });
    return { data, sizes: frames.map((f) => f.length), description, rate, peak: +(20 * Math.log10(peak)).toFixed(1), spoken };
  }, { clips, total, cuts: rows.map((r) => r.from), under: UNDER_VOICE, between: BETWEEN });
  writeFileSync(`${outBase}.aac`, Buffer.from(result.data, "base64"));
  writeFileSync(`${outBase}.json`, JSON.stringify({ sizes: result.sizes, description: result.description, rate: result.rate }));
  console.log("voice track", result.sizes.length, "frames, peak", result.peak, "dB");
  return result.spoken;
}
