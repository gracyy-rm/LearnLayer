// Original background music, synthesised here (nothing to license). Runs in the browser page.
// Returns a stereo pair as long as the video. cuts: scene start times, total: seconds.
// Scene order (see timeline.mjs): 0 hook, 1 problem, 2 open, 3 study, 4 explain, 5 source, 6 viz,
// 7 quiz, 8 ask, 9 progress, 10 select, 11 formula, 12 outro.
export async function composeMusic({ cuts, total, rate }) {
  const ctx = new OfflineAudioContext(2, Math.round(total * rate), rate);
  const beat = 60 / 100, bar = beat * 4, outro = cuts.at(-1);
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const gainNode = (value, to) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
  const filter = (type, frequency, to, q = 0.7) => {
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = q; f.connect(to); return f;
  };

  // --- mixing desk: glue compressor, a room, a tempo echo, and a "pumped" group that ducks under the kick
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -20; master.ratio.value = 3; master.attack.value = 0.01; master.release.value = 0.2;
  master.connect(ctx.destination);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const impulse = ctx.createBuffer(2, rate * 2.2, rate);
  for (let c = 0; c < 2; c++) impulse.getChannelData(c).forEach((_, i, d) => (d[i] = random() * (1 - i / d.length) ** 3.2));
  const room = ctx.createConvolver(); room.buffer = impulse; room.connect(gainNode(0.5, master));
  const reverb = gainNode(1, filter("highpass", 300, room));
  const echo = ctx.createDelay(2), feedback = gainNode(0.34, echo);
  echo.delayTime.value = beat * 0.75; echo.connect(filter("lowpass", 3200, feedback)); echo.connect(gainNode(0.3, master));
  const pump = gainNode(1, master);
  const noise = ctx.createBuffer(1, rate * 2, rate);
  noise.getChannelData(0).forEach((_, i, d) => (d[i] = random()));

  const envelope = (at, level, attack, hold, release) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.setTargetAtTime(0, at + Math.max(attack, hold), release / 3);
    return g;
  };
  const place = (node, pan, to, sends = {}) => {
    const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p).connect(to);
    if (sends.room) p.connect(gainNode(sends.room, reverb));
    if (sends.echo) p.connect(gainNode(sends.echo, echo));
  };
  const osc = (type, freq, at, stop, detune = 0) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune; o.start(at); o.stop(stop); return o;
  };
  // Two-operator FM: electric piano with ratio 1, glassy bell with ratio 3.
  const fm = (midi, at, hold, level, { ratio = 1, index = 1.6, release = 0.6, pan = 0, to = pump, sends } = {}) => {
    if (at >= total) return;
    const f = hz(midi), stop = at + hold + release * 2;
    const carrier = osc("sine", f, at, stop), modulator = osc("sine", f * ratio, at, stop), depth = ctx.createGain();
    depth.gain.setValueAtTime(f * index, at);
    depth.gain.setTargetAtTime(f * index * 0.12, at, 0.18);
    modulator.connect(depth).connect(carrier.frequency);
    const env = envelope(at, level, 0.006, hold, release);
    carrier.connect(env);
    place(env, pan, to, sends);
  };
  const pad = (tones, at, length, level, from, to) => tones.forEach((m, i) => [-9, 9].forEach((cents) => {
    const env = envelope(at, level, 0.6, length, 1.1), low = ctx.createBiquadFilter();
    low.type = "lowpass"; low.frequency.setValueAtTime(from, at); low.frequency.linearRampToValueAtTime(to, at + length);
    osc("sawtooth", hz(m), at, at + length + 2.2, cents).connect(low).connect(env);
    place(env, cents > 0 ? 0.55 : -0.55, pump, { room: 0.35 });
  }));
  const bass = (midi, at, length) => {
    const env = envelope(at, 0.2, 0.012, length, 0.12);
    osc("sine", hz(midi), at, at + length + 0.3).connect(env);
    osc("triangle", hz(midi + 12), at, at + length + 0.3).connect(filter("lowpass", 420, gainNode(0.35, env)));
    place(env, 0, pump);
  };
  const hit = (at, length, level, type, frequency, pan = 0, sends) => {
    const src = ctx.createBufferSource(), env = ctx.createGain();
    src.buffer = noise;
    env.gain.setValueAtTime(level, at); env.gain.exponentialRampToValueAtTime(0.0005, at + length);
    src.connect(filter(type, frequency, env));
    place(env, pan, master, sends);
    src.start(at, Math.abs(random()), length + 0.02);
  };
  const kick = (at, level = 0.34) => {
    const o = osc("sine", 120, at, at + 0.4), env = ctx.createGain();
    o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(46, at + 0.11);
    env.gain.setValueAtTime(level, at); env.gain.exponentialRampToValueAtTime(0.0005, at + 0.32);
    o.connect(env).connect(master);
    hit(at, 0.012, level * 0.25, "highpass", 3000);
    pump.gain.setValueAtTime(1, at); pump.gain.linearRampToValueAtTime(0.55, at + 0.02); pump.gain.linearRampToValueAtTime(1, at + beat * 0.8);
  };
  const clap = (at) => [0, 0.012, 0.025].forEach((d, i) => hit(at + d, i === 2 ? 0.16 : 0.03, 0.11, "bandpass", 1500, 0, { room: 0.5 }));
  const riser = (end, length, level) => {
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), env = ctx.createGain(), at = end - length;
    src.buffer = noise; src.loop = true; band.type = "bandpass"; band.Q.value = 1.2;
    band.frequency.setValueAtTime(350, at); band.frequency.exponentialRampToValueAtTime(6500, end);
    env.gain.setValueAtTime(0.0001, at); env.gain.exponentialRampToValueAtTime(level, end); env.gain.linearRampToValueAtTime(0, end + 0.12);
    src.connect(band).connect(env); place(env, 0, master, { room: 0.4 });
    src.start(at); src.stop(end + 0.15);
  };

  // --- the song: Fmaj9, G6, Em7, Am9
  const chords = [
    { root: 41, keys: [57, 60, 64, 67] }, { root: 43, keys: [59, 62, 64, 67] },
    { root: 40, keys: [55, 59, 62, 64] }, { root: 45, keys: [55, 60, 64, 71] },
  ];
  // Melody, one list per bar: [beat, note, beats held]. A question in bars 1-2, its answer in 3-4.
  const themes = [
    [[[0, 76, 0.5], [0.5, 79, 0.5], [1.5, 81, 1], [3, 79, 0.5]], [[0, 74, 1.5], [2, 76, 0.5], [2.5, 74, 1]],
     [[0, 71, 0.5], [0.5, 74, 0.5], [1.5, 79, 1], [3, 76, 0.5]], [[0, 76, 2], [2.5, 72, 0.5], [3, 74, 0.75]]],
    [[[0, 84, 0.75], [1, 81, 0.5], [2, 79, 0.5], [2.5, 81, 1]], [[0.5, 83, 0.5], [1, 79, 1.5], [3, 76, 0.5]],
     [[0, 79, 0.75], [1, 76, 0.5], [2, 74, 0.5], [2.5, 76, 1]], [[0, 72, 1], [1.5, 76, 0.5], [2, 81, 1.5]]],
  ];
  const [, problem, , study, , , viz, , ask, , select] = cuts;

  for (let n = 0; n * bar < outro - 0.1; n++) {
    const at = n * bar, chord = chords[n % 4], length = Math.min(bar, outro - at);
    const full = at >= study - 1, breakdown = at >= ask - 0.5 && at < select - 0.5, groove = full && !breakdown;
    const when = (b) => at + b * beat;
    const inside = (b) => when(b) < outro - 0.05;

    pad(chord.keys.map((m) => m - 12), at, length, 0.016, full ? 900 : 500, full ? 1500 : 900);
    [[0, 1.2, 0.07], [1.5, 0.8, 0.05], [2.75, 1, 0.055]].forEach(([b, hold, level]) => // electric piano
      inside(b) && chord.keys.forEach((m, i) => fm(m, when(b) + i * 0.014, hold * beat, level,
        { pan: (i - 1.5) * 0.22, sends: { room: 0.3 } })));

    if (at >= problem - 1) {
      [[0, 0, 1.2], [1.5, 0, 0.4], [2, 12, 0.5], [2.75, 7, 0.9]].forEach(([b, up, len]) => inside(b) && bass(chord.root + up, when(b), len * beat));
      for (let e = 0; e < 8; e++) { // hats with a little swing
        const b = e / 2 + (e % 2 ? 0.06 : 0);
        if (inside(b)) hit(when(b), e % 2 ? 0.07 : 0.035, e % 2 ? 0.05 : 0.028, "highpass", 8500, e % 2 ? 0.3 : -0.2);
      }
    }
    if (groove) {
      [0, 2, 2.5].forEach((b) => inside(b) && kick(when(b), b === 2.5 ? 0.2 : 0.34));
      [1, 3].forEach((b) => inside(b) && clap(when(b)));
      if (n % 4 === 3) [3.25, 3.5, 3.75].forEach((b, i) => inside(b) && hit(when(b), 0.08, 0.04 + i * 0.02, "bandpass", 2200)); // fill
    }
    if (full) {
      const theme = themes[at >= viz - 1 && at < ask ? 1 : 0][n % 4];
      for (const [b, m, len] of theme) {
        if (inside(b)) fm(m, when(b), len * beat * 0.8, breakdown ? 0.05 : 0.062,
          { ratio: 3, index: 0.9, release: 0.5, pan: 0.12, to: master, sends: { room: 0.45, echo: 0.6 } });
      }
    } else {
      for (let e = 0; e < 8; e += 2) { // opening: sparse glassy notes
        if (inside(e / 2)) fm(chord.keys[[0, 2, 3, 1][e / 2]] + 12, when(e / 2), beat * 0.4, 0.04,
          { ratio: 3, index: 0.7, to: master, sends: { room: 0.6, echo: 0.5 } });
      }
    }
  }

  // --- moments
  riser(problem, 1.6, 0.05);
  riser(study, 2.2, 0.08); hit(study, 1.4, 0.07, "highpass", 5000, 0, { room: 0.6 });
  riser(select, 2, 0.07); hit(select, 1.4, 0.06, "highpass", 5000, 0, { room: 0.6 });
  riser(outro, 2.4, 0.11);
  cuts.slice(2, -1).forEach((at) => at !== study && at !== select && riser(at, 0.45, 0.028));

  // --- ending: one bright chord that rings out
  kick(outro, 0.4);
  hit(outro, 2.2, 0.1, "highpass", 4500, 0, { room: 0.8 });
  const hold = total - outro - 1.5;
  bass(41, outro, hold);
  pad([53, 57, 60, 64], outro, hold, 0.02, 2200, 600);
  [57, 60, 64, 67, 72].forEach((m, i) => fm(m, outro + i * 0.045, hold, 0.075, { release: 1.6, sends: { room: 0.5 } }));
  [76, 79, 84, 88].forEach((m, i) => fm(m, outro + 0.6 + i * beat * 0.5, 0.5, 0.05,
    { ratio: 3, index: 0.8, release: 1.4, to: master, sends: { room: 0.8, echo: 0.6 } }));

  const audio = await ctx.startRendering();
  return [audio.getChannelData(0), audio.getChannelData(1)];
}
