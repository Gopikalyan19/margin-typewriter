(() => {
  const $ = id => document.getElementById(id);

  /* ---------- Fit the stage to the screen ---------- */
  // Each section's stage is zoomed to fit the viewport; the fixed top bar uses the same scale.
  const stages = [...document.querySelectorAll('.stage')];
  const fit = () => {
    const w = innerWidth, h = innerHeight;
    const stack = w < 560 && h > w * 1.25;             // narrow portrait phone
    document.documentElement.classList.toggle('stacked', stack);
    let navScale = 1;
    stages.forEach(st => {
      st.classList.toggle('stack', stack);
      const W = +(stack ? st.dataset.sw : st.dataset.w), H = +(stack ? st.dataset.sh : st.dataset.h);
      const s = Math.min(w / W, h / H);                 // whole layout always fits the screen
      // on a phone, let the stage grow to the full screen height; --ex is the extra room (design px)
      const Hf = stack ? Math.max(H, h / s) : H;
      st.style.height = stack ? Hf + 'px' : '';
      st.style.setProperty('--ex', (Hf - H).toFixed(1) + 'px');
      st.style.setProperty('--s', s.toFixed(5));
      st.parentElement.style.width = W * s + 'px';
      st.parentElement.style.height = Hf * s + 'px';
      navScale = s;
    });
    document.documentElement.style.setProperty('--s', navScale.toFixed(5));
  };
  fit();
  addEventListener('resize', fit);

  /* ---------- State (saved in this browser) ---------- */
  const COLS = 36;
  const FACES = ['Special Elite', 'Courier Prime', 'Courier New'];
  const INKS  = [['Black ink', '#2A2927'], ['Red ink', '#A3261D']];
  const DEFAULT_TEXT = 'Monday, 9:04 am\n\nDear reader,\n\nThis is a real typewriter. There\nis no delete: Backspace steps back\nand you type over. Del lays down\ncorrection tape. Listen for the\nbell, then hit Return.\n\n';
  const store = (() => { try { return JSON.parse(localStorage.getItem('margin') || '{}'); } catch { return {}; } })();
  const SPACINGS = [['Single', 2], ['One and a half', 3], ['Double', 4]];   // in half-line units
  const PAGE_UNITS = 98;                                                     // 50 lines of single spacing
  let replaying = null;                                  // a replay is playing in the machine (nothing is saved meanwhile)
  const state = {
    page: null, text: '',
    face: store.face || 0, ink: store.ink || 0, sound: store.sound !== false, loud: !!store.loud,
    paper: store.paper || 0, goal: store.goal || 0, spacing: store.spacing || 0,
    margins: store.margins && store.margins.r ? store.margins : { l: 0, r: COLS - 3 },   // margin stops (cols); COLS is the paper edge
    machine: store.machine || 0, lamp: !!store.lamp, from: store.from || "",            // keyboard sound machine, desk lamp, your name on letters
    wear: store.wear || 0,                                                               // how spent the ribbon is, 0..1
  };
  // the page in the machine: saved grid, else older saved text, else the sample letter
  state.page = store.page && store.page.cells ? store.page
    : (typeof store.text === 'string' && !store.text.startsWith('Monday, 9:04 am\n\nDear reader,')) ? textToPage(store.text)
    : textToPage(DEFAULT_TEXT, true);
  state.text = pageToText(state.page);
  const html = document.documentElement;
  const PAPERS = [['Cream', ''], ['White bond', 'paper-bond'], ['Legal pad', 'paper-legal'], ['Ruled', 'paper-ruled'], ['Scalloped', 'paper-scallop']];
  // Scalloped stationery: every edge is a run of soft round bumps, with the corners in a dip.
  // Returns an SVG path (also usable as a canvas Path2D). bottom:false leaves the bottom edge straight.
  const scallopPath = (W, H, { amp = 6, period = 32, bottom = true } = {}) => {
    const d = (t, len) => { const p = len / Math.max(1, Math.round(len / period)); return amp * (1 - Math.pow(Math.abs(Math.sin(Math.PI * t / p)), .55)); };
    // each edge runs between the corner dips at (amp, amp), so the four edges meet cleanly
    const pts = [], step = .5, LW = W - 2 * amp, LH = (bottom ? H - 2 * amp : H - amp);
    for (let t = 0; t <= LW; t += step) pts.push([amp + t, d(t, LW)]);                           // top
    for (let t = 0; t <= LH; t += step) pts.push([W - d(t, LH), amp + t]);                       // right
    if (bottom) for (let t = LW; t >= 0; t -= step) pts.push([amp + t, H - d(t, LW)]);           // bottom
    else pts.push([W, H], [0, H]);
    for (let t = LH; t >= 0; t -= step) pts.push([d(t, LH), amp + t]);                           // left
    return 'M' + pts.map(([x, y]) => x.toFixed(2) + ' ' + y.toFixed(2)).join('L') + 'Z';
  };
  (() => {                                                   // the sheet in the machine: 160 x 166, its bottom hides behind the platen
    const p = scallopPath(160, 166, { bottom: false }), svg = body => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='160' height='166' viewBox='0 0 160 166'>${body}</svg>`)}")`;
    html.style.setProperty('--scallop', svg(`<path d='${p}' fill='#000'/>`));
    html.style.setProperty('--scallop-edge', svg(`<path d='${p}' fill='none' stroke='#CFC8BA' stroke-width='.8'/>`));
  })();
  const GOALS = [0, 250, 500, 1000];
  const countWords = t => (t.match(/\S+/g) || []).length;

  /* ---------- This sitting: pace, writing time, words added, goal ---------- */
  const sitting = { strokes: [], active: 0, last: 0, words: null, added: 0, done: false, started: false };
  const stroke = () => {                                   // called for every character typed
    const now = performance.now();
    if (sitting.last && now - sitting.last < 8000) sitting.active += (now - sitting.last) / 1000;   // pauses over 8s don't count
    sitting.last = now; sitting.strokes.push(now); sitting.started = true;
  };
  const paintSitting = () => {
    const now = performance.now();
    sitting.strokes = sitting.strokes.filter(t => now - t < 60000);
    const s = sitting.strokes;
    let wpm = 0;
    if (s.length > 4 && now - sitting.last < 8000) wpm = Math.round(s.length / 5 / (Math.max(10000, now - s[0]) / 60000));
    document.getElementById('statPace').textContent = wpm;
    const a = Math.floor(sitting.active);
    document.getElementById('statTime').textContent = `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
    document.getElementById('statAdded').textContent = '+' + sitting.added;
  };
  const paintGoal = () => {
    const g = GOALS[state.goal], w = sitting.words || 0, reached = !!g && w >= g;
    document.getElementById('goalBtn').textContent = g ? g + ' words' : 'Off';
    document.getElementById('goalFill').style.width = (g ? Math.min(1, w / g) * 100 : 0) + '%';
    document.getElementById('panelR').classList.toggle('goal-done', reached);
    document.getElementById('panelR').classList.toggle('goal-on', !!g);
    document.getElementById('goalNote').textContent = !g ? 'No goal set' : reached ? 'Goal reached. Keep going.' : `${g - w} ${g - w === 1 ? 'word' : 'words'} to go`;
    if (reached && !sitting.done && sitting.started) { sfx.bell(); toast(`Goal reached: ${g} words.`); }
    sitting.done = reached;
  };
  const onWords = (w, typed) => {
    if (typed && sitting.words !== null && w > sitting.words) { sitting.added += w - sitting.words; logWords(w - sitting.words); }
    sitting.words = w; paintGoal(); paintSitting();
  };
  setInterval(paintSitting, 1000);

  /* ---------- Kitchen timer: wind it for a writing sprint, it rings the bell when time is up ---------- */
  const TIMERS = [0, 10, 15, 25, 45];                       // minutes
  const timer = { i: 0, end: 0, total: 0 };
  const paintTimer = () => {
    const panel = document.getElementById('panelR'), m = TIMERS[timer.i];
    const left = timer.end ? Math.max(0, timer.end - Date.now()) : 0;
    document.getElementById('timerBtn').textContent = m ? m + ' min' : 'Off';
    document.getElementById('timerFill').style.width = (timer.end ? left / timer.total * 100 : 0) + '%';
    const s = Math.ceil(left / 1000);
    document.getElementById('timerNote').textContent = !m ? 'Wind it for a sprint'
      : timer.end ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left · keep typing` : 'Time is up. Well done.';
    panel.classList.toggle('timer-run', !!timer.end);
    panel.classList.toggle('timer-ring', !!m && !timer.end);
    if (timer.end && !left) {                               // ding ding ding
      timer.end = 0;
      [0, 380, 760].forEach(t => setTimeout(() => sfx.bell(), t));
      toast(`Time is up: ${m} minutes. ${sitting.added} words this sitting.`);
      paintTimer();
    }
  };
  document.getElementById('timerBtn').addEventListener('click', () => {
    timer.i = (timer.i + 1) % TIMERS.length;
    const m = TIMERS[timer.i];
    timer.total = m * 60000; timer.end = m ? Date.now() + timer.total : 0;
    paintTimer();
    if (m) toast(`Timer wound: ${m} minutes. Go.`);
  });
  setInterval(() => { if (timer.end) paintTimer(); }, 500);
  paintTimer();

  /* ---------- This week: a desk calendar, a day gets an x when you write on it ---------- */
  const DAYS_KEY = 'margin-days';
  const days = (() => { try { return JSON.parse(localStorage.getItem(DAYS_KEY) || '{}'); } catch { return {}; } })();
  const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const paintDays = () => {
    const box = document.getElementById('days'), today = new Date();
    box.innerHTML = '';
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today); d.setDate(today.getDate() - i);
      const k = dayKey(d), n = days[k] || 0;
      const el = document.createElement('span');
      el.className = 'day' + (n ? ' on' : '') + (i === 0 ? ' today' : '');
      el.title = `${d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}: ${n ? n + (n === 1 ? ' word' : ' words') : 'no writing'}`;
      el.innerHTML = `<b></b>${'SMTWTFS'[d.getDay()]}`;
      box.appendChild(el);
    }
    let streak = 0;                                          // days in a row, counting today or ending yesterday
    for (let d = new Date(today), first = true; ; d.setDate(d.getDate() - 1), first = false) {
      if (days[dayKey(d)]) streak++; else if (!first) break; else continue;
    }
    document.getElementById('streakNote').textContent = streak > 1 ? `${streak} in a row` : '';
  };
  const logWords = n => {
    if (n <= 0) return;
    const k = dayKey(new Date()), fresh = !days[k];
    days[k] = (days[k] || 0) + n;
    try { localStorage.setItem(DAYS_KEY, JSON.stringify(days)); } catch {}
    if (fresh) paintDays();
  };
  paintDays();
  const save = () => {
    if (replaying) return;
    try {
      localStorage.setItem('margin', JSON.stringify(state));
      const el = document.getElementById('savedAt');
      if (el) { el.textContent = 'saved'; el.title = 'Saved in this browser at ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    } catch {}
  };

  /* ---------- Keyboard (round typewriter keys) ---------- */
  const deck = $('deck');
  const keyEls = {};
  // Four staggered rows, like a real manual: each row sits a little lower, nearer and further right.
  // Every key sits on one column grid, PITCH apart, each row staggered right by a fixed part of a key
  // (Q half a key right of 1, A a quarter more, Z half more), the way the key levers fan out on a real machine.
  // Rows nearer the typist are a little larger (perspective); each row scales about the machine's centre line,
  // so the columns stay true. Margin release and backspace are small round keys in the grid, as on many
  // manuals; lock, return and shift are the wide ones. X0 is chosen so the rows sit balanced in the well.
  const PITCH = 15.6, KEY = 12, PILL = 18, KB_MID = 140;
  const PILL_OFF = KEY / 2 + (PITCH - KEY) + PILL / 2;            // centre of a wide key from the centre of its neighbour
  const X0 = KB_MID - 79;                                          // where the "1" column sits
  const rows = [
    { keys: '1234567890-', top: 198, off: 0,    scale: .9,  left: ['`', 'mr', 'round'] },   // mr = margin release
    { keys: 'qwertyuiop',  top: 215, off: .5,   scale: .94, right: ['Backspace', 'back', 'round'] },
    { keys: 'asdfghjkl;',  top: 232, off: .75,  scale: .97, left: ['CapsLock', 'lock'], right: ['Enter', 'ret'] },
    { keys: 'zxcvbnm,./',  top: 249, off: 1.25, scale: 1,   left: ['Shift', 'shift'] },
  ];
  const mk = (cls, label) => { const k = document.createElement('span'); k.className = 'tkey ' + cls; k.textContent = label; return k; };
  const put = (row, el, cx, w) => { el.style.position = 'absolute'; el.style.top = '0'; el.style.left = (cx - w / 2) + 'px'; row.appendChild(el); };
  const side = ([name, label, round], cx, dir) => round                // a round side key takes the next column; a wide one sits beside
    ? [keyEls[name] = mk('word', label), cx + dir * PITCH, KEY]
    : [keyEls[name] = mk('pill', label), cx + dir * PILL_OFF, PILL];
  rows.forEach(r => {
    const row = document.createElement('div');
    row.className = 'absolute left-0 pointer-events-auto';
    Object.assign(row.style, { top: r.top + 'px', width: '280px', height: KEY + 'px', transform: `scale(${r.scale})`, transformOrigin: `${KB_MID}px ${KEY / 2}px` });
    const first = X0 + r.off * PITCH, last = first + (r.keys.length - 1) * PITCH;
    if (r.left) put(row, ...side(r.left, first, -1));
    [...r.keys].forEach((ch, i) => put(row, keyEls[ch] = mk('', ch), first + i * PITCH, KEY));
    if (r.right) put(row, ...side(r.right, last, 1));
    deck.appendChild(row);
  });
  const spaceRow = document.createElement('div');
  spaceRow.className = 'absolute left-0 right-0 top-[265px] flex justify-center pointer-events-auto';
  spaceRow.appendChild(keyEls[' '] = mk('bar', ''));
  deck.appendChild(spaceRow);
  // a key goes down and springs back up (taps from clicks, phones and pasted text; physical keys are held below)
  const press = el => { if (!el || el.classList.contains('down')) return; el.classList.add('down'); setTimeout(() => el.classList.remove('down'), 110); };
  Object.entries(keyEls).forEach(([name, el]) => { el.dataset.key = name; });

  /* ---------- Sound (Web Audio, no files) ---------- */
  /*
    A synthesized manual typewriter. Every sound is built from the parts of the real mechanism:
      key     = strike on the platen (sharp click) + type-bar ring (short metallic partials)
                + rubber platen thump + escapement tick + key/type-bar springing back
      space   = escapement only (no type bar): dull thunk + tick
      return  = lever grab + line-feed ratchet + carriage sliding back over the rack + margin-stop clunk
      bell    = small struck bell with inharmonic overtones
    Everything runs through a short "desk & room" reverb and a compressor.
  */
  let ac, bus, wetBus, noiseBuf, master, tone, bodyIn, clickBuf, bodyConv;
  /*
    Three machines. Each one scales the same mechanism: how big and heavy the parts are (pitch, decay),
    how much steel there is to ring (body modes) and how hard it lands.
      Classic  : a mid-century desk machine
      Office   : a heavy standard office typewriter, deep and solid, long ring
      Portable : a light travel machine, thin case, bright and quick
  */
  const MACHINES = [
    ['Classic',  { pitch: 1,    dur: 1,    mode: 1,    decay: 1,    body: 1,    gain: 1 }],
    ['Office',   { pitch: .8,   dur: 1.3,  mode: .74,  decay: 1.55, body: 1.3,  gain: 1.12 }],
    ['Portable', { pitch: 1.28, dur: .72,  mode: 1.42, decay: .62,  body: .72,  gain: .86 }],
  ];
  const SND = () => MACHINES[state.machine || 0][1];
  const buildBody = () => {                       // the steel body as an impulse response (see below)
    const SR = ac.sampleRate, p = SND();
    const blen = Math.floor(SR * .22 * Math.max(1, p.decay)), body = ac.createBuffer(2, blen, SR);
    const modes = [ // [Hz, decay s, level]
      [168, .085, .45], [312, .07, .55], [447, .06, .9], [631, .05, .7], [884, .042, .75], [1187, .036, .6],
      [1546, .03, .55], [2032, .026, .5], [2611, .02, .42], [3290, .016, .34], [4180, .012, .26], [5470, .008, .18],
    ];
    for (let ch = 0; ch < 2; ch++) {
      const d = body.getChannelData(ch);
      modes.forEach(([f, dec, amp]) => {
        const fr = f * p.mode * (1 + (Math.random() - .5) * .012) * (ch ? 1.004 : 1), ph = Math.random() * Math.PI * 2, dk = dec * p.decay;
        for (let i = 0; i < blen; i++) { const tt = i / SR; d[i] += amp * Math.exp(-tt / dk) * Math.sin(2 * Math.PI * fr * tt + ph); }
      });
      for (let i = 0; i < blen; i++) d[i] = d[i] * .055 + (Math.random() * 2 - 1) * Math.exp(-i / SR / .006) * .5 * .055;
    }
    bodyConv.buffer = body;
  };
  const audio = () => {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = .002; comp.release.value = .12;
    master = ac.createGain(); master.gain.value = state.loud ? .8 : .42;
    tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.Q.value = .5; tone.frequency.value = state.loud ? 12000 : 6000; // soft = warmer, less clicky
    comp.connect(tone).connect(master).connect(ac.destination);
    const SR = ac.sampleRate;
    // desk & room: a short, dark reflection tail (generated, no files)
    const len = Math.floor(SR * .35), ir = ac.createBuffer(2, len, SR);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * .35; d[i] = lp * Math.pow(1 - i / len, 3.4) * (i < 80 ? i / 80 : 1); }
    }
    const verb = ac.createConvolver(); verb.buffer = ir;
    wetBus = ac.createGain(); wetBus.gain.value = .2;
    wetBus.connect(verb).connect(comp);
    bus = ac.createGain(); bus.connect(comp); bus.connect(wetBus);
    /*
      The machine's steel body. A real typewriter "clack" is mostly the frame ringing after the slug hits:
      a cluster of damped resonances (stamped sheet steel, the segment, the platen rod). We build that as an
      impulse response from damped modes and run every impact through it, so all strikes share one body.
    */
    bodyConv = ac.createConvolver(); bodyConv.normalize = false;
    buildBody();                                   // modes scaled for the chosen machine
    bodyIn = ac.createGain(); bodyIn.gain.value = 1;
    const bodyOut = ac.createGain(); bodyOut.gain.value = .9;
    const bodyHP = ac.createBiquadFilter(); bodyHP.type = 'highpass'; bodyHP.frequency.value = 90;
    bodyIn.connect(bodyConv).connect(bodyHP).connect(bodyOut).connect(bus);
    // one reusable second of white noise, and a sharp click (the slug's leading edge)
    noiseBuf = ac.createBuffer(1, SR, SR);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    clickBuf = ac.createBuffer(1, 48, SR);
    const cd = clickBuf.getChannelData(0);
    for (let i = 0; i < 48; i++) cd[i] = Math.exp(-i / 5) * (i % 2 ? -.7 : 1);
    return ac;
  };
  const vary = (v, amt = .08) => v * (1 + (Math.random() * 2 - 1) * amt);

  // filtered noise burst with a fast exponential envelope
  const burst = (t, { dur = .01, type = 'bandpass', freq = 3000, q = 1, gain = .5, attack = .0005, to = bus } = {}) => {
    const a = ac, src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), p = SND();
    freq = Math.min(18000, freq * p.pitch); dur *= p.dur; gain *= p.gain;
    src.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    src.connect(f).connect(g).connect(to);
    src.start(t, Math.random() * .8); src.stop(t + dur + .02);
  };
  // decaying sine partial (metal ring, bell)
  const partial = (t, freq, dur, gain, type = 'sine', to = bus) => {
    const o = ac.createOscillator(), g = ac.createGain(), p = SND();
    freq *= p.pitch; dur *= p.dur; gain *= p.gain;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + .001);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(to); o.start(t); o.stop(t + dur + .02);
  };
  // pitched-down thump (platen rubber, the space bar, the frame on the desk)
  const thump = (t, f0, f1, dur, gain, to = bus) => {
    const o = ac.createOscillator(), g = ac.createGain(), p = SND();
    f0 *= p.pitch; f1 *= p.pitch; dur *= p.dur; gain *= p.gain;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + .002);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(to); o.start(t); o.stop(t + dur + .02);
  };
  // a hard knock into the steel body (it rings with the machine's own modes)
  const knock = (t, gain, bright = 1) => {
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = clickBuf; f.type = 'lowpass'; f.frequency.value = 2600 + 5000 * bright; f.Q.value = .4;
    g.gain.value = gain * SND().body;
    src.connect(f).connect(g).connect(bodyIn); src.start(t);
  };
  const panned = (pan) => {
    if (!ac.createStereoPanner) return bus;
    const p = ac.createStereoPanner(); p.pan.value = pan; p.connect(bus);
    return p;
  };

  // where a key sits on the keyboard (for stereo) and its own typebar "voice"
  const KEYROWS = ['1234567890-', 'qwertyuiop', 'asdfghjkl;', 'zxcvbnm,./'];
  const keyInfo = ch => {
    const c = (ch || '').toLowerCase();
    for (const r of KEYROWS) { const i = r.indexOf(c); if (i >= 0) return { pan: ((i + .5) / r.length - .5) * .5, pitch: 1 + (((c.charCodeAt(0) * 7919) % 13) - 6) * .006 }; }
    return { pan: 0, pitch: 1 };
  };
  // key velocity follows rhythm: a fast run is lighter, a slow deliberate key hits harder
  let lastHit = 0;
  const velocity = () => {
    const now = performance.now(), gap = now - lastHit; lastHit = now;
    return vary(Math.max(.72, Math.min(1.05, .68 + gap / 700)), .1);
  };
  const heldKeys = new Set();                     // real keys still held down (their release is heard on keyup)

  const escapement = (t, v = 1) => {              // the carriage is let go one tooth: a small, bright tick
    burst(t, { dur: .004, freq: vary(4300, .06), q: 5, gain: .16 * v });
    burst(t + .0025, { dur: .007, freq: vary(2400, .08), q: 4, gain: .12 * v });
    knock(t, .12 * v, .9);
  };
  const keyRelease = (pan = 0, v = .8) => {       // the key springs back up into its guide
    const t = audio().currentTime + .002, to = panned(pan);
    burst(t, { dur: .006, freq: vary(1700, .1), q: 2.2, gain: .085 * v, to });
    burst(t + .004, { dur: .004, freq: vary(3200, .1), q: 3, gain: .05 * v, to });
    knock(t, .035 * v, .3);
  };

  const keyStrike = (ch) => {
    const t0 = audio().currentTime + .002, v = velocity() * .62, k = keyInfo(ch), to = panned(k.pan);
    // 1. finger takes the key down (soft, from where the key sits)
    burst(t0, { dur: .005, freq: vary(1150, .1), q: 1.6, gain: .07 * v, to });
    // 2. the typebar flies up and the slug hits ribbon, paper and platen at the printing point
    const t = t0 + vary(.017, .15);
    burst(t, { dur: .0035, type: 'highpass', freq: 2400 * k.pitch, q: .7, gain: .5 * v, attack: .0004 });      // crack
    burst(t, { dur: .011, freq: vary(3100, .08) * k.pitch, q: 1.1, gain: .32 * v, attack: .0006 });            // ribbon & paper slap
    thump(t, vary(230, .06) * k.pitch, 95, .03, .34 * v);                                                     // rubber platen
    burst(t, { dur: .03, type: 'lowpass', freq: 520, q: .7, gain: .2 * v });
    // 3. the steel frame rings with the blow (this is what makes it sound like a machine)
    knock(t, .95 * v, .75 + Math.random() * .25);
    partial(t, vary(2120, .04) * k.pitch, .035, .022 * v, 'triangle');                                        // the typebar itself
    // 4. escapement lets the carriage step
    escapement(t + vary(.011, .2), v);
    // 5. the typebar drops back onto its felt rest
    const r = t + vary(.058, .12);
    thump(r, 170, 85, .025, .12 * v);
    burst(r, { dur: .012, type: 'lowpass', freq: 900, q: .8, gain: .1 * v });
    knock(r, .14 * v, .25);
    // 6. the key comes back up: on a real key we wait for its keyup, otherwise it follows on its own
    if (!heldKeys.size) setTimeout(() => state.sound && keyRelease(k.pan, v), 85 + Math.random() * 40);
  };

  const spaceBar = () => {
    const t = audio().currentTime + .002, v = velocity() * .85;
    thump(t, 125, 62, .08, .5 * v);                                     // the long bar bottoms out
    burst(t, { dur: .045, type: 'lowpass', freq: 480, q: .7, gain: .32 * v });
    burst(t, { dur: .01, freq: 1050, q: 1.3, gain: .15 * v });
    knock(t, .3 * v, .35);
    escapement(t + vary(.024, .15), 1.15 * v);
    if (!heldKeys.size) setTimeout(() => state.sound && keyRelease(0, v * 1.2), 90 + Math.random() * 40);
  };

  const backSpace = () => {                       // the carriage is pulled back one tooth against its spring
    const t = audio().currentTime + .002, v = vary(.85, .1);
    thump(t, 150, 78, .04, .28 * v);
    burst(t, { dur: .012, freq: 1250, q: 2, gain: .2 * v });
    knock(t, .25 * v, .4);
    burst(t + .028, { dur: .005, freq: vary(2900, .05), q: 4, gain: .18 * v });
    knock(t + .028, .2 * v, .8);
  };

  const carriageReturnSound = (cols = 20) => {
    const t = audio().currentTime + .005;
    // lever grabbed and pushed
    thump(t, 160, 90, .05, .35);
    burst(t, { dur: .02, freq: 1400, q: 1.5, gain: .25 });
    // line-feed ratchet: two quick pawl clicks as the platen turns one line
    [.035, .075].forEach((dt, i) => {
      burst(t + dt, { dur: .012, freq: vary(2600, .05), q: 4, gain: .35 - i * .08 });
      knock(t + dt, .3 - i * .08, .8);
      partial(t + dt, vary(3900, .04), .03, .03, 'triangle');
    });
    // carriage slides back; longer the further it travelled
    const s = t + .1, dur = Math.min(.55, .14 + cols * .011);
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf; f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(1400, s); f.frequency.exponentialRampToValueAtTime(700, s + dur);
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(.22, s + .04);
    g.gain.setValueAtTime(.2, s + dur - .05);
    g.gain.linearRampToValueAtTime(0, s + dur);
    src.connect(f).connect(g).connect(bus); src.start(s, Math.random() * .3); src.stop(s + dur + .05);
    // the escapement rack ticking past (the "zzzrrrt")
    let x = s + .02, step = .016;
    while (x < s + dur - .02) {
      burst(x, { dur: .006, freq: vary(2300, .15), q: 3, gain: vary(.11, .4) });
      x += step * vary(1, .25); step *= .985;
    }
    // hits the margin stop: heavy metal clunk with a ring
    const e = s + dur;
    thump(e, 130, 55, .14, .85);
    knock(e, 1.6, .7);                                                   // the whole frame rings with the stop
    burst(e, { dur: .008, type: 'highpass', freq: 2000, q: .7, gain: .6 });
    burst(e, { dur: .06, type: 'lowpass', freq: 700, q: .8, gain: .5 });
    [[820, .12, .05], [1330, .09, .04], [2470, .06, .03]].forEach(([fq, d, gn]) => partial(e, vary(fq, .03), d, gn, 'triangle'));
    burst(e + .05, { dur: .02, freq: 1800, q: 2, gain: .12 });         // small rebound
  };

  const bellSound = () => {
    const t = audio().currentTime + .01, f = vary(1760, .01);
    // struck bell: inharmonic partials, the higher ones die first
    [[1, 1.4, .16], [2.32, .9, .07], [4.25, .5, .04], [6.1, .25, .02], [8.9, .12, .01]]
      .forEach(([m, d, g]) => partial(t, f * m, d, g));
    burst(t, { dur: .006, type: 'highpass', freq: 5000, gain: .12 });   // hammer tick
  };

  const sfx = {
    key:   (ch) => state.sound && keyStrike(ch),
    up:    (ch) => state.sound && keyRelease(keyInfo(ch).pan),
    space: () => state.sound && spaceBar(),
    back:  () => state.sound && backSpace(),
    bell:  () => state.sound && bellSound(),
    ret:   (cols) => state.sound && carriageReturnSound(cols),
    // paper and post: a crease, a sheet sliding, wax pressed, a rubber postmark (no machine body in these)
    crease: () => { if (!state.sound) return; const t = audio().currentTime + .002;
      burst(t, { dur: .16, freq: 2600, q: .6, gain: .07, attack: .05 }); burst(t + .13, { dur: .03, freq: 4800, q: 1.4, gain: .09 }); burst(t + .15, { dur: .02, freq: 1500, q: 1, gain: .06 }); },
    slide:  () => { if (!state.sound) return; const t = audio().currentTime + .002;
      burst(t, { dur: .5, freq: 1900, q: .45, gain: .06, attack: .18 }); burst(t + .05, { dur: .42, freq: 4200, q: .8, gain: .03, attack: .2 }); },
    seal:   () => { if (!state.sound) return; const t = audio().currentTime + .002;
      thump(t, 140, 55, .16, .32); burst(t, { dur: .05, freq: 700, q: .8, gain: .14 }); },
    crack:  () => { if (!state.sound) return; const t = audio().currentTime + .002;
      burst(t, { dur: .02, freq: 3200, q: 2, gain: .16 }); burst(t + .03, { dur: .03, freq: 2100, q: 1.5, gain: .12 }); thump(t, 220, 120, .05, .12); },
    stamp:  () => { if (!state.sound) return; const t = audio().currentTime + .002;
      thump(t, 190, 70, .09, .42); burst(t, { dur: .025, freq: 1100, q: .9, gain: .2 }); },
  };

  /* ---------- Paper rendering ---------- */
  /*
    The page works like real paper in a real machine. It is a grid: rows (in half-line units, so 1½ spacing
    works) and columns (one carriage step each). Every cell keeps all the letters struck on it, each in the
    ink it was struck with, so typing over a letter overstrikes it. Nothing is ever deleted: Backspace only
    moves the carriage; correction tape (Delete) whites a cell out so it can be typed over.
      page = { cells: { "row,col": [[char, ink], ...] }, wo: { "row,col": 1 }, row, col, sample }
  */
  function blankPage() { return { cells: {}, wo: {}, row: 0, col: 0 }; }
  function wrapText(text) {                              // only used to load plain text (old saves, the sample)
    const out = [];
    text.split('\n').forEach(par => {
      let rest = par;
      while (rest.length > COLS) {
        let cut = rest.lastIndexOf(' ', COLS);
        if (cut <= 0) cut = COLS;
        out.push(rest.slice(0, cut));
        rest = rest.slice(rest[cut] === ' ' ? cut + 1 : cut);
      }
      out.push(rest);
    });
    return out;
  }
  function textToPage(text, sample = false) {
    const p = blankPage(), lines = wrapText(text.replace(/\n+$/, '\n'));
    lines.forEach((l, i) => [...l].forEach((ch, c) => { if (ch !== ' ') p.cells[`${i * 2},${c}`] = [[ch, 0]]; }));
    p.row = (lines.length - 1) * 2; p.col = lines[lines.length - 1].length;
    if (sample) p.sample = true;
    return p;
  }
  function pageToText(p) {                               // what the page says (the last letter struck in each cell)
    const rows = {};
    for (const k in p.cells) {
      const [r, c] = k.split(',').map(Number), s = p.cells[k];
      if (s.length) (rows[r] ||= [])[c] = s[s.length - 1][0];
    }
    const keys = Object.keys(rows).map(Number);
    if (!keys.length) return '';
    const max = Math.max(...keys), out = [];
    for (let r = 0; r <= max; r++) {
      if (rows[r]) out.push(Array.from(rows[r], ch => ch || ' ').join('').replace(/\s+$/, ''));
      else if (r % 2 === 0) out.push('');
    }
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }

  const input = $('input'), linesEl = $('lines'), carriage = $('carriage'), machine = $('machine');
  const UNIT = 3.9, CW = 3.9, VIEW = 34;                 // half-line height, carriage step, visible half-lines
  let typedNow = false, lastRow = state.page.row;
  // deterministic pseudo-random per strike, so the ink "impression" doesn't flicker between renders
  const rnd = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
  const render = () => {
    const P = state.page, rows = {};
    const addRow = k => { const [r, c] = k.split(',').map(Number); if (r <= P.row && P.row - r <= VIEW) ((rows[r] ||= new Set())).add(c); };
    for (const k in P.cells) addRow(k);
    for (const k in P.wo) addRow(k);
    const frag = document.createDocumentFragment();
    for (const r in rows) {
      const row = document.createElement('div');
      row.className = 'trow'; row.style.bottom = (P.row - r) * UNIT + 'px';
      rows[r].forEach(c => {
        const key = `${r},${c}`, cell = document.createElement('span');
        cell.className = 'cell'; cell.style.left = c * CW + 'px';
        if (P.wo[key]) { const w = document.createElement('i'); w.className = 'wo'; cell.appendChild(w); }
        (P.cells[key] || []).forEach(([ch, ink, inkAmt], j) => {
          const s = document.createElement('span');
          s.className = 'ch'; s.textContent = ch;
          const r1 = rnd(+r * 3 + j, c), r2 = rnd(c + j * 5, +r + 7);
          s.style.color = INKS[ink] ? INKS[ink][1] : INKS[0][1];
          s.style.opacity = (inkAmt != null ? inkAmt * (.9 + r1 * .1) : .78 + r1 * .22).toFixed(2);   // how hard it was struck, how worn the ribbon
          s.style.transform = `translate(${((r2 - .5) * .5).toFixed(2)}px, ${((r1 - .5) * .7).toFixed(2)}px)`;  // type slugs never land twice the same
          cell.appendChild(s);
        });
        row.appendChild(cell);
      });
      frag.appendChild(row);
    }
    const caret = document.createElement('span');
    caret.className = 'caret'; caret.style.left = Math.min(P.col, COLS - 1) * CW + 'px';
    caret.style.color = INKS[state.ink][1];
    frag.appendChild(caret);
    linesEl.replaceChildren(frag);

    // paper feed: the platen turns, so the whole sheet slides by the change in rows
    if (P.row !== lastRow) {
      linesEl.animate([{ transform: `translateY(${(P.row - lastRow) * UNIT}px)` }, { transform: 'none' }],
        { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' });
      lastRow = P.row;
    }

    state.text = pageToText(P);
    const words = countWords(state.text);
    $('wordCount').textContent = `${words} ${words === 1 ? 'word' : 'words'} on this sheet`;
    $('wordCount2').textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    const line = Math.floor(P.row / 2) + 1;
    $('posInfo').textContent = P.row > PAGE_UNITS ? 'end of the page' : `line ${line} of 50`;
    $('posInfo').title = `Column ${P.col + 1}`;
    onWords(words, typedNow); typedNow = false;
    machine.classList.toggle('typed', !P.sample);
    carriage.style.transform = `translateX(${(COLS / 2 - P.col) * 0.5}px)`;
  };
  const applySettings = () => {
    machine.style.setProperty('--face', `"${FACES[state.face]}"`);
    machine.style.setProperty('--ink', INKS[state.ink][1]);
    $('faceBtn').textContent = FACES[state.face];
    $('inkBtn').textContent = INKS[state.ink][0];
    $('soundBtn').textContent = !state.sound ? 'Silent' : state.loud ? 'Loud' : 'Soft';
    if (master) { master.gain.value = state.loud ? .8 : .42; tone.frequency.value = state.loud ? 12000 : 6000; }
    const reader = $('reader');
    reader.style.setProperty('--face', `"${FACES[state.face]}"`);
    reader.style.setProperty('--ink', INKS[state.ink][1]);
    const sh = $('sheet');
    PAPERS.forEach(p => p[1] && sh.classList.remove(p[1]));
    if (PAPERS[state.paper][1]) sh.classList.add(PAPERS[state.paper][1]);
    $('paperBtn').textContent = PAPERS[state.paper][0];
    $('spacingBtn').textContent = SPACINGS[state.spacing][0];
    $('ribbon').style.background = state.ink
      ? 'linear-gradient(180deg,#A3261D 0 50%,#1C1B19 50% 100%)'
      : 'linear-gradient(180deg,#1C1B19 0 50%,#A3261D 50% 100%)';
  };
  applySettings();
  render();

  /* ---------- Typing ---------- */
  // Put the cursor in the typewriter.
  const desk = $('desk');
  const toDesk = () => input.focus({ preventScroll: true });
  /*
    The typebar basket. Every key has its own steel typebar; they lie in a half-circle around the typing
    point, pivoting on the segment. Seen from the front, a resting bar is a short stub (it lies flat, pointing
    away); when its key is struck it swings up so the type slug on its tip hits the paper, then drops back.
    Order follows the keyboard, left to right, so left-hand keys use bars on the left of the fan.
  */
  const basket = $('basket');
  const BASKET_ORDER = (() => {
    const rows = ['1234567890-', 'qwertyuiop', 'asdfghjkl;', 'zxcvbnm,./'], keys = [];
    rows.forEach((r, ri) => [...r].forEach((ch, i) => keys.push([ch, (i + .5) / r.length + ri * .004])));
    return keys.sort((a, b) => a[1] - b[1]).map(k => k[0]);
  })();
  const SHIFTED = { '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': '-', ':': ';', '<': ',', '>': '.', '?': '/', '"': "'", "'": ';' };
  const BARS = BASKET_ORDER.length;                       // one per key, 41 bars
  const PIVOT_R = 26, CX = 48, CY = 8;                    // typing point inside the basket box
  const barEls = BASKET_ORDER.map((ch, i) => {
    const th = (-80 + 160 * i / (BARS - 1)) * Math.PI / 180;     // fan from left to right, below the typing point
    const px = CX + PIVOT_R * Math.sin(th), py = CY + PIVOT_R * Math.cos(th);
    const b = document.createElement('i');
    b.className = 'tbar';
    b.style.left = px + 'px'; b.style.top = (py - PIVOT_R) + 'px';
    b.style.setProperty('--a', (-th * 180 / Math.PI).toFixed(2) + 'deg');
    basket.appendChild(b);
    return b;
  });
  const barFor = ch => {
    let c = (ch || '').toLowerCase();
    c = SHIFTED[c] || c;
    const i = BASKET_ORDER.indexOf(c);
    return barEls[i >= 0 ? i : (c.charCodeAt(0) * 31) % BARS];
  };
  // A real typebar is linked to its key: it swings up as the key goes down, hits, rebounds a little and
  // hangs there while the key is held, then falls back to the rest when the key comes up.
  const pinned = new Map();                               // physical key code -> its typebar
  const pinBar = (code, ch) => { if (code && ch !== ' ') pinned.set(code, barFor(ch)); };
  const dropBar = bar => {
    const hold = bar._hold; if (!hold) return;
    bar._hold = null;
    const a = bar.style.getPropertyValue('--a');
    const from = getComputedStyle(bar).transform;
    hold.cancel();
    bar.animate([{ transform: from }, { transform: `rotate(${a}) scaleY(.3)` }],
      { duration: 90, easing: 'cubic-bezier(.5,0,.9,.5)' }).onfinish = () => { if (!bar._hold) bar.classList.remove('up'); };
  };
  const releaseBar = code => { const bar = pinned.get(code); if (!bar) return; pinned.delete(code);
    if (![...pinned.values()].includes(bar)) dropBar(bar); };
  const releaseAllBars = () => { const bars = new Set(pinned.values()); pinned.clear(); bars.forEach(dropBar); };
  const strike = (ch) => {
    const bar = barFor(ch), a = bar.style.getPropertyValue('--a');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bar.classList.add('up');
      if (bar._hold) { bar._hold.cancel(); bar._hold = null; }
      if ([...pinned.values()].includes(bar)) {           // key still held: hang just off the platen
        bar._hold = bar.animate([
          { transform: `rotate(${a}) scaleY(.3)` },
          { transform: `rotate(${a}) scaleY(1)`, offset: .3, easing: 'cubic-bezier(.3,0,.6,1)' },  // hits (~20ms, with the sound)
          { transform: `rotate(${a}) scaleY(.82)` },                                                // rebounds and waits for the key
        ], { duration: 70, fill: 'forwards' });
        $('ribbon').animate([{ transform: 'none' }, { transform: 'translateY(-1.3px)', offset: .3 }, { transform: 'none' }], { duration: 120 });
        document.querySelectorAll('.spool').forEach(sp => { sp.classList.remove('spin'); void sp.offsetWidth; sp.classList.add('spin'); });
        return;
      }
      bar.animate([
        { transform: `rotate(${a}) scaleY(.3)` },
        { transform: `rotate(${a}) scaleY(1)`, offset: .14, easing: 'cubic-bezier(.6,0,.9,.6)' },   // flies up and hits (~20ms, with the sound)
        { transform: `rotate(${a}) scaleY(.96)`, offset: .22 },                                      // tiny rebound off the platen
        { transform: `rotate(${a}) scaleY(.3)` },                                                   // falls back onto the rest
      ], { duration: 150, easing: 'linear' }).onfinish = () => { if (!bar._hold) bar.classList.remove('up'); };
      // the ribbon vibrator lifts the ribbon into the path of the slug
      $('ribbon').animate([{ transform: 'none' }, { transform: 'translateY(-1.3px)', offset: .14 }, { transform: 'none' }], { duration: 150 });
    }
    // ribbon advances: spools tick round
    document.querySelectorAll('.spool').forEach(sp => {
      sp.classList.remove('spin'); void sp.offsetWidth; sp.classList.add('spin');
    });
  };
  // The carriage slide is timed to the sound: grab + ratchet (0.1s), then slide, then the stop.
  const carriageReturn = cols => {
    const dur = Math.min(.55, .14 + cols * .011);
    carriage.style.transition = `transform ${dur}s cubic-bezier(.45,0,.25,1) .1s`;
    setTimeout(() => { carriage.style.transition = ''; }, (dur + .15) * 1000);
    sfx.ret(cols);
  };

  /* ---------- The mechanism ---------- */
  // Margin stops sit on the carriage scale; COLS is the edge of the paper itself.
  // The margin release lets the carriage run past the right stop (up to the paper edge) and back past the left one.
  let released = false;
  const LM = () => state.margins.l, RM = () => state.margins.r;
  const bellCol = () => Math.max(LM() + 1, RM() - 6);      // the bell rings six spaces before the right margin
  const stopAt = () => released ? COLS : RM();
  const setRelease = on => {
    released = on;
    if (keyEls['`']) keyEls['`'].classList.toggle('held', on);
  };
  const marginRelease = () => {
    setRelease(!released); sfx.back();
    if (released) tell('mr', 'Margin released. Type past the stop, up to the paper edge. Return locks it again.');
  };
  // Uneven strikes: a quick, confident run lands harder than a slow hesitant key; little fingers hit lighter.
  // A worn ribbon gives less ink with every letter.
  let lastStrikeAt = 0;
  const PINKY = new Set([...'qaz1p;/0-']);
  const strikeInk = ch => {
    const now = performance.now(), gap = now - lastStrikeAt; lastStrikeAt = now;
    const force = Math.max(.7, Math.min(1, 1.07 - gap / 2600));              // 120ms gaps ≈ full, 1s+ ≈ light
    const finger = PINKY.has(ch.toLowerCase()) ? .88 : 1;
    const ribbon = 1 - .62 * Math.pow(state.wear, 1.2);
    const jitter = .94 + Math.random() * .1;
    return +Math.max(.22, Math.min(1, force * finger * ribbon * jitter)).toFixed(2);
  };
  const WEAR_PER_STRIKE = 1 / 18000;                          // a ribbon is spent after ~3,500 words
  const TAB = 5;                                 // tab stops every five spaces
  let told = {};
  const tell = (key, msg) => { if (!told[key]) { told[key] = true; toast(msg); } };
  const commit = () => { render(); save(); };
  const paperOut = () => state.page.row > PAGE_UNITS;
  const step = (P, to) => {                      // move the carriage; ring the bell when it passes the bell point
    if (P.col < bellCol() && to >= bellCol()) sfx.bell();
    P.col = to;
  };
  const jam = () => {                            // keys lock at the right margin, the way a real machine does
    sfx.back();
    machine.classList.remove('jam'); void machine.offsetWidth; machine.classList.add('jam');
    if (released) tell('edge', 'That is the edge of the paper. Press Return.');
    else tell('margin', 'Right margin. Press Return, or ` (margin release) to finish the word.');
  };

  // Feeding paper by hand: a fresh sheet waits behind the platen until you turn a knob to roll it in.
  const FEED = 5;                                // knob turns to bring a sheet up to the first line
  const noPaper = () => state.page.feed !== undefined;
  let pulling = false;                           // the old sheet is on its way out
  const turnKnob = d => document.querySelectorAll('#machine .tw-knob').forEach(k =>
    k.animate([{ backgroundPosition: '0 0, 0 0' }, { backgroundPosition: `0 0, 0 ${d * 2.6}px` }], { duration: 140, easing: 'ease-out' }));
  const paintFeed = (animate = true) => {
    const sheet = $('sheet'), f = noPaper() ? state.page.feed / FEED : 1;
    if (!animate) sheet.style.transition = 'none';
    sheet.style.setProperty('--feed', f);
    if (!animate) { void sheet.offsetWidth; sheet.style.transition = ''; }
    machine.classList.toggle('nopaper', noPaper());
  };
  const feedPaper = () => {
    const P = state.page;
    P.feed++; turnKnob(1);
    if (P.feed >= FEED) { delete P.feed; sfx.back(); setTimeout(() => sfx.space(), 90); toast('The sheet is in. Type away.'); }
    else sfx.back();
    paintFeed(); save();
  };


  /* Keystroke log: every change to the page is written down with its timing, so it can be replayed
     (and sent along with a letter). Ops: k = strike, s = space, w = correction tape, p = carriage moved. */
  const LOG_MAX = 8000;
  let logAt = 0;
  const clone = o => JSON.parse(JSON.stringify(o));
  const beginLog = () => {                       // call before the page changes
    const P = state.page;
    if (replaying || P.log) return;
    P.log = []; logAt = 0;
    P.logBase = { cells: clone(P.cells), wo: clone(P.wo), row: P.row, col: P.col };   // what was on it already
  };
  const logOp = (...op) => {
    const P = state.page;
    if (replaying || !P.log || P.log.length >= LOG_MAX) return;
    const now = performance.now(), dt = logAt ? Math.min(2000, Math.round(now - logAt)) : 0; logAt = now;
    P.log.push([dt, ...op]);
  };
  const typeChar = (ch, quiet = false) => {
    const P = state.page;
    if (pulling || replaying) return false;
    if (noPaper()) { sfx.back(); tell('nopaper', 'No paper in the machine. Turn a platen knob (or press ↓) to feed the sheet in.'); return false; }
    if (paperOut()) { sfx.back(); tell('out', 'The paper has run out. Pull it out with “Fresh sheet”.'); return false; }
    if (P.col >= stopAt()) { if (!quiet) jam(); return false; }
    beginLog();
    delete P.sample;
    if (ch === ' ') { logOp('s', P.row, P.col); if (!quiet) sfx.space(); }
    else {
      const key = `${P.row},${P.col}`, amt = quiet ? .9 : strikeInk(ch);
      logOp('k', P.row, P.col, ch, state.ink, amt);
      (P.cells[key] ||= []).push([ch, state.ink, amt]);
      if (P.cells[key].length > 4) P.cells[key].shift();          // more strikes than that is just a blot
      state.wear = Math.min(1, (state.wear || 0) + WEAR_PER_STRIKE);
      if (!quiet) { sfx.key(ch); strike(ch); }
    }
    step(P, P.col + 1);
    if (!quiet) stroke();
    typedNow = true;
    return true;
  };
  // the carriage won't step back past the left stop unless the margin is released
  const backLimit = () => (released || state.page.col < LM()) ? 0 : LM();
  const backspace = () => {                      // carriage moves back one space. Nothing is erased.
    if (replaying) return;
    const P = state.page;
    if (P.col > backLimit()) { beginLog(); P.col--; logOp('p', P.row, P.col, 'b'); sfx.back(); delete P.sample; }
    else { sfx.back(); if (P.col === LM() && LM() > 0) tell('left', 'Left margin. Press ` (margin release) to go past it.'); }
    commit();
  };
  const correct = () => {                        // correction tape: step back and white the letter out
    if (replaying) return;
    const P = state.page;
    if (P.col <= backLimit()) { sfx.back(); return; }
    beginLog(); P.col--; delete P.sample;
    const key = `${P.row},${P.col}`;
    if (P.cells[key]) { delete P.cells[key]; P.wo[key] = 1; }
    logOp('w', P.row, P.col);
    sfx.back(); setTimeout(() => sfx.space(), 60);
    commit();
  };
  const tab = () => {
    if (replaying) return;
    const P = state.page;
    if (P.col >= stopAt()) { jam(); return; }
    beginLog();
    step(P, Math.min(stopAt(), Math.max(LM(), (Math.floor(P.col / TAB) + 1) * TAB)));
    logOp('p', P.row, P.col, 't');
    sfx.space(); delete P.sample; commit();
  };
  const ret = (quiet = false) => {               // carriage return: back to the left margin, platen turns
    if (replaying) return;
    const P = state.page, cols = Math.abs(P.col - LM());
    if (!noPaper()) beginLog();
    P.col = LM(); setRelease(false);
    if (!noPaper()) { P.row += SPACINGS[state.spacing][1]; delete P.sample; logOp('p', P.row, P.col, 'r'); }
    if (!quiet) carriageReturn(cols);
    if (paperOut()) tell('out', 'That was the last line. Pull the page out with “Fresh sheet”.');
    commit();
  };
  const roll = d => {                            // turn the platen knob: the paper moves up or down half a line
    if (pulling || replaying) return;
    if (noPaper()) { feedPaper(); return; }      // no sheet yet: the knob feeds one in
    const P = state.page, to = Math.max(0, Math.min(PAGE_UNITS + 2, P.row + d));
    if (to === P.row) return;
    turnKnob(d > 0 ? 1 : -1);
    beginLog(); P.row = to; logOp('p', P.row, P.col, 'u'); sfx.back(); commit();
  };
  const typeText = text => {                     // pasted text is typed out, returning at the margin
    const quiet = text.length > 3;
    for (const ch of text) {
      if (ch === '\n') { ret(quiet); continue; }
      if (ch === '\t') { tab(); continue; }
      if (!typeChar(ch, quiet) && state.page.col >= stopAt() && quiet) { ret(true); typeChar(ch, true); }
    }
    commit();
  };

  // A hidden textarea catches the keyboard (and phone keyboards). It always holds two invisible
  // characters, so a Backspace still registers on an "empty" field. Whatever comes in is struck, then cleared.
  const SENT = '​​';
  const resetInput = () => { input.value = SENT; input.setSelectionRange(SENT.length, SENT.length); };
  resetInput();
  const downKeys = new Map();                     // physical key code -> the drawn key it holds down
  const liftKey = code => { const el = downKeys.get(code); if (!el) return; downKeys.delete(code);
    if (![...downKeys.values()].includes(el)) el.classList.remove('down'); };
  const liftAll = () => { downKeys.forEach(el => el.classList.remove('down')); downKeys.clear(); };
  input.addEventListener('keydown', e => {
    if (replaying) { if (e.key !== 'Escape' && !e.ctrlKey && !e.metaKey) e.preventDefault(); return; }   // hands off while it replays
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); download(); return; }
    if (e.key === 'Delete' || ((e.ctrlKey || e.altKey) && e.key === 'Backspace')) { e.preventDefault(); press(keyEls.Backspace); correct(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '`' || e.key === '~' || e.code === 'Backquote') {   // the margin release key (top left, like on the machine)
      e.preventDefault(); if (!e.repeat) { press(keyEls['`']); marginRelease(); } return;
    }
    if (e.key.length === 1) {                      // a manual machine has no auto-repeat; and we hear each key come back up
      if (e.repeat) { e.preventDefault(); return; }
      heldKeys.add(e.code || e.key);
      pinBar(e.code, e.key);
    }
    if (e.key === 'Tab') { e.preventDefault(); tab(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); roll(-1); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); roll(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); press(keyEls.Backspace); backspace(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); press(keyEls[' ']); typeChar(' '); commit(); return; }
    if (e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); return; }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const el = keyEls[k] || keyEls[SHIFTED[e.key]] || (e.key.length === 1 ? keyEls[' '] : null);
    if (el && e.code) { el.classList.add('down'); downKeys.set(e.code, el); }   // stays down until you let go
    else press(el);
  });
  input.addEventListener('input', e => {
    const v = input.value;
    if (v.length < SENT.length || e.inputType === 'deleteContentBackward') backspace();
    else {
      const add = v.replace(/​/g, '').replace(/\r/g, '');
      if (add.length === 1) { press(keyEls[add === '\n' ? 'Enter' : add.toLowerCase()] || keyEls[SHIFTED[add]] || keyEls[' ']); if (add === '\n') ret(); else { typeChar(add); commit(); } }
      else if (add) typeText(add);
    }
    resetInput();
  });
  input.addEventListener('focus', () => { machine.classList.add('focused'); resetInput(); });
  input.addEventListener('blur', () => { machine.classList.remove('focused'); heldKeys.clear(); liftAll(); releaseAllBars(); });
  input.addEventListener('keyup', e => { liftKey(e.code); releaseBar(e.code); if (heldKeys.delete(e.code || e.key)) sfx.up(e.key); });
  input.addEventListener('click', resetInput);

  // Typing anywhere on the page goes to the typewriter
  addEventListener('keydown', e => {
    if (document.activeElement === input || e.ctrlKey || e.metaKey || e.altKey || openModalEl()) return;
    if (document.activeElement && document.activeElement.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab')) return;
    if (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace') toDesk();
  });

  /* ---------- Click the drawn keys to type ---------- */
  let shiftOnce = false, capsLock = false;
  deck.addEventListener('pointerdown', e => {
    const k = e.target.closest('.tkey');
    if (!k) return;
    e.preventDefault();                       // keep focus where it is (no mobile keyboard pop-up)
    const name = k.dataset.key;
    if (name === 'CapsLock') { capsLock = !capsLock; k.classList.toggle('held', capsLock); sfx.back(); return; }
    if (name === 'Shift') { shiftOnce = !shiftOnce; k.classList.toggle('held', shiftOnce); sfx.back(); return; }
    press(k);
    if (name === '`') { marginRelease(); return; }
    if (name === 'Backspace') { backspace(); return; }
    if (name === 'Enter') { ret(); return; }
    let ch = name;
    if (capsLock || shiftOnce) ch = ch.toUpperCase();
    if (shiftOnce) { shiftOnce = false; keyEls.Shift.classList.remove('held'); }
    typeChar(ch); commit();
  });

  /* ---------- The drawer: pages you've pulled out of the machine ---------- */
  const DRAWER_KEY = 'margin-drawer';
  let drawer = (() => { try { return JSON.parse(localStorage.getItem(DRAWER_KEY) || '[]'); } catch { return []; } })();
  const paintDrawerCount = () => { const c = $('drawerCount'); c.textContent = drawer.length; c.dataset.n = drawer.length; };
  const saveDrawer = () => { try { localStorage.setItem(DRAWER_KEY, JSON.stringify(drawer)); } catch {} paintDrawerCount(); };
  const fileCurrent = () => {                               // put the page in the drawer (skip blank pages and the sample)
    if (!state.text.trim() || state.page.sample) return false;
    drawer.unshift({ text: state.text, page: JSON.parse(JSON.stringify(state.page)), at: Date.now() });
    drawer = drawer.slice(0, 60);
    saveDrawer(); return true;
  };
  paintDrawerCount();

  /* ---------- Dialogs ---------- */
  const readerEl = $('reader'), drawerEl = $('drawer');
  const openModalEl = () => document.querySelector('.modal:not([hidden])');
  const openModal = m => { m.hidden = false; const b = m.querySelector('.modal-x'); if (b) b.focus({ preventScroll: true }); };
  const closeModal = m => { m.hidden = true; input.focus({ preventScroll: true }); };
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(m); }));

  // Read the whole page (the sheet only shows the last lines)
  $('readBtn').addEventListener('click', () => {
    reading = null; $('readImg').hidden = true; $('readText').hidden = false; $('readPaper').classList.remove('as-image', 'scallop'); $('readerTitle').textContent = 'The whole page';
    $('readText').textContent = state.text.trim() ? state.text : 'This page is blank.';
    openModal(readerEl); $('readPaper').scrollTop = 0;
    if (state.paper === 4 && state.text.trim()) {             // scalloped stationery: show the sheet itself, wavy edges and all
      sheetCanvas(state.page, { scale: 5, backdrop: false }).then(cv => {
        if (readerEl.hidden || reading) return;
        $('readImg').src = cv.toDataURL('image/png');
        $('readImg').hidden = false; $('readText').hidden = true; $('readPaper').classList.add('as-image', 'scallop');
      });
    }
  });
  $('printBtn').addEventListener('click', () => window.print());
  $('readSaveBtn').addEventListener('click', () => {
    if (!reading) { download(); return; }
    dl(new Blob([withStamp(pageToText(reading.page))], { type: 'text/plain' }), 'margin-letter.txt'); toast('Letter saved as margin-letter.txt');
  });
  $('copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(pageToText(readerPage())); toast('Copied. Paste it anywhere.'); }
    catch { const r = document.createRange(); r.selectNodeContents($('readText')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selected. Press Ctrl+C to copy.'); }
  });
  $('saveAllBtn').addEventListener('click', () => {           // every filed page, newest first, in one file
    const pages = (state.text.trim() && !state.page.sample ? [{ text: state.text, at: Date.now() }] : []).concat(drawer);   // the page in the machine too
    if (!pages.length) { toast('Nothing written yet.'); return; }
    const rule = '\n\n' + '- '.repeat(18).trim() + '\n\n';
    const body = pages.map(p => new Date(p.at).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' }) + ' · ' + countWords(p.text) + ' words\n\n' + p.text.replace(/\s+$/, '')).join(rule) + '\n';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([body], { type: 'text/plain' })), download: 'margin-drawer.txt' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`${pages.length} ${pages.length === 1 ? 'page' : 'pages'} saved as margin-drawer.txt`);
  });

  const CLIP = '<svg class="pc-clip" viewBox="0 0 11 30" aria-hidden="true"><path d="M8.5 9V23.5a3 3 0 0 1-6 0V5.5a2.2 2.2 0 0 1 4.4 0V21a.9.9 0 0 1-1.8 0V9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
  const paintDrawer = (animate = true) => {
    const list = $('drawerList'), q = $('drawerSearch').value.trim().toLowerCase();
    const n = drawer.length;
    const setSub = k => { $('drawerSub').textContent = q ? `${k} of ${n} ${n === 1 ? 'page' : 'pages'}` : `${n} ${n === 1 ? 'page' : 'pages'} filed`; };
    setSub(n);
    list.replaceChildren();
    if (!n) {
      list.innerHTML = '<div class="drawer-empty">The drawer is empty.<small>Pull a page out with “Fresh sheet” and it will wait here.</small></div>';
      return;
    }
    const shown = drawer.map((p, i) => [p, i]).filter(([p]) => !q || p.text.toLowerCase().includes(q));
    setSub(shown.length);
    if (!shown.length) {
      list.innerHTML = '<div class="drawer-empty">No page mentions that.<small>Try another word.</small></div>';
      return;
    }
    shown.forEach(([p, i], k) => {
      const d = new Date(p.at), words = countWords(p.text);
      const card = document.createElement('div');
      card.className = 'page-card'; card.tabIndex = 0; card.dataset.i = i;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Open the page filed ${d.toLocaleDateString()}, ${words} words`);
      card.style.setProperty('--r', (((i * 37) % 7) - 3) * .55 + 'deg');      // a slightly untidy pile
      card.style.setProperty('--sr', -3 - ((i * 13) % 6) + 'deg');            // each stamp lands a bit differently
      card.style.setProperty('--i', animate ? k : 0);
      if (!animate) card.style.animation = 'none';
      if (i % 3 === 0) card.insertAdjacentHTML('beforeend', CLIP);
      const stamp = document.createElement('span'); stamp.className = 'pc-stamp';
      stamp.textContent = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
      const pre = document.createElement('pre'); pre.textContent = p.text.slice(0, 700);
      const meta = document.createElement('div'); meta.className = 'page-meta';
      const info = document.createElement('span');
      const time = document.createElement('span'); time.className = 'pc-time';
      time.textContent = ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      info.append(`${words} ${words === 1 ? 'word' : 'words'}`, time);
      const toss = document.createElement('button');
      toss.type = 'button'; toss.className = 'pc-toss'; toss.textContent = 'toss'; toss.setAttribute('aria-label', 'Throw this page away');
      meta.append(info, toss);
      const conf = document.createElement('div'); conf.className = 'pc-confirm';
      conf.innerHTML = 'Throw this page<br>away for good?<button type="button" class="pc-yes">Throw it away</button><button type="button" class="pc-no">Keep it</button>';
      card.append(stamp, pre, meta, conf);
      list.appendChild(card);
    });
  };
  const openPage = i => {
    if (replaying) stopReplay(false);
    const page = drawer.splice(i, 1)[0];
    fileCurrent();                                          // the page in the machine goes to the drawer
    saveDrawer();
    state.page = page.page && page.page.cells ? page.page : textToPage(page.text); lastRow = state.page.row;
    delete state.page.feed; setRelease(false); paintFeed(false);
    render(); save(); closeModal(drawerEl);
    sfx.ret(COLS); toast('Page is back in the machine.');
  };
  $('drawerList').addEventListener('click', e => {
    const card = e.target.closest('.page-card'); if (!card) return;
    const i = +card.dataset.i;
    if (e.target.closest('.pc-toss')) { card.classList.add('confirming'); card.querySelector('.pc-no').focus(); return; }
    if (e.target.closest('.pc-no')) { card.classList.remove('confirming'); card.focus(); return; }
    if (e.target.closest('.pc-yes')) {
      card.classList.add('out'); sfx.back();
      setTimeout(() => { drawer.splice(i, 1); saveDrawer(); paintDrawer(false); }, 320);
      return;
    }
    if (card.classList.contains('confirming')) return;
    openPage(i);
  });
  $('drawerList').addEventListener('keydown', e => {
    const card = e.target.closest('.page-card');
    if (card && e.target === card && !card.classList.contains('confirming') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPage(+card.dataset.i); }
  });
  $('drawerSearch').addEventListener('input', () => paintDrawer(false));
  $('drawerBtn').addEventListener('click', () => { $('drawerSearch').value = ''; paintDrawer(); openModal(drawerEl); });

  // Focus mode: only the machine
  const setFocus = on => {
    html.classList.toggle('focus', on);
    $('focusBtn').textContent = on ? 'Leave focus' : 'Focus mode';
    toast(on ? 'Focus mode. Esc to leave.' : 'Focus mode off.');
    input.focus({ preventScroll: true });
  };
  $('focusBtn').addEventListener('click', () => setFocus(!html.classList.contains('focus')));
  // the less-used page actions fold away under "More"
  $('moreBtn').addEventListener('click', () => {
    const open = $('moreActs').hidden;
    $('moreActs').hidden = !open; $('moreBtn').setAttribute('aria-expanded', open);
  });

  // Goal and paper stock
  $('goalBtn').addEventListener('click', () => {
    state.goal = (state.goal + 1) % GOALS.length; save(); sitting.done = true; paintGoal();
    sitting.done = !!GOALS[state.goal] && (sitting.words || 0) >= GOALS[state.goal];
    toast(GOALS[state.goal] ? `Goal: ${GOALS[state.goal]} words on this sheet.` : 'Goal off.');
  });
  $('paperBtn').addEventListener('click', () => { state.paper = (state.paper + 1) % PAPERS.length; applySettings(); save(); });
  $('spacingBtn').addEventListener('click', () => { state.spacing = (state.spacing + 1) % SPACINGS.length; applySettings(); save(); toast(`Line spacing: ${SPACINGS[state.spacing][0].toLowerCase()}.`); });

  /* ---------- Controls ---------- */
  // Fresh sheet: the old page is pulled up out of the machine and filed; the new one waits behind the platen
  // until you feed it in with the knob (quiet = straight in, ready to type).

  const newSheet = (quiet) => {
    if (replaying) stopReplay(false);
    if (pulling || replaying) return;
    const filed = fileCurrent();
    const load = () => {
      state.page = blankPage(); state.page.col = LM(); setRelease(false);
      if (!quiet) state.page.feed = 0;
      lastRow = 0; told = {}; resetInput(); paintFeed(false); render(); save();
    };
    if (quiet) { load(); return; }
    if (noPaper()) { toast('The machine is empty. Turn a knob to feed the sheet in.'); return; }
    pulling = true; sfx.ret(COLS);
    const pull = $('sheet').animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-70px)', opacity: 0 }],
      { duration: 320, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
    setTimeout(() => {
        pulling = false; load(); pull.cancel();
        toast(filed ? 'Page filed in the drawer. Turn a knob to feed a fresh sheet.' : 'Turn a knob to feed a fresh sheet.');
      }, 330);
  };
  // Arriving from "Start typing" (#start): clear the sample letter on first use, then type.
  if (location.hash === '#start') {
    if (state.page.sample) newSheet(true);
    history.replaceState(null, '', location.pathname);
  }
  toDesk();
  $('lever').addEventListener('click', () => { ret(); input.focus({ preventScroll: true }); });
  // the platen knobs: click the left one to roll the paper back, the right one to feed it on
  const knobs = document.querySelectorAll('#machine .tw-knob');
  knobs.forEach((k, i) => {
    k.style.pointerEvents = 'auto'; k.style.cursor = 'ns-resize';
    k.title = i ? 'Platen knob: feed the paper (Down arrow)' : 'Platen knob: roll the paper back (Up arrow)';
    k.addEventListener('pointerdown', e => { e.preventDefault(); roll(noPaper() ? 1 : i ? 1 : -1); });
    k.addEventListener('wheel', e => { e.preventDefault(); roll(e.deltaY > 0 ? 1 : -1); }, { passive: false });   // or spin it
  });
  paintFeed(false);

  /* ---------- Margin stops: drag them along the scale; the bell and the return follow ---------- */
  const SCALE_X0 = 62 + 11, SCALE_DX = CW;                // a stop sits right under its column on the sheet (carriage px)
  const stopEls = { l: $('stopL'), r: $('stopR') };
  const placeStops = () => {
    ['l', 'r'].forEach(s => {
      stopEls[s].style.left = (SCALE_X0 + state.margins[s] * SCALE_DX - 1.5) + 'px';
      $(s === 'l' ? 'guideL' : 'guideR').style.left = (11 + state.margins[s] * CW) + 'px';
    });
  };
  ['l', 'r'].forEach(side => {
    const el = stopEls[side];
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch {}
      machine.classList.add('margining');
      const rect = machine.querySelector('.scale').getBoundingClientRect();
      const move = ev => {
        const x = 52 + (ev.clientX - rect.left) / rect.width * 180;          // carriage px along the scale
        const m = state.margins;
        let c = Math.round((x - SCALE_X0) / SCALE_DX);
        c = side === 'l' ? Math.max(0, Math.min(m.r - 10, c)) : Math.max(m.l + 10, Math.min(COLS, c));
        if (c !== m[side]) { m[side] = c; placeStops(); sfx.back(); }
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        machine.classList.remove('margining');
        const P = state.page;
        if (!P.col || P.col < state.margins.l) P.col = state.margins.l;   // a carriage at the far left sits against the new stop
        commit();
        toast(`Margins set: column ${state.margins.l + 1} to ${state.margins.r}. The bell rings 6 before the right one.`);
        input.focus({ preventScroll: true });
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  });
  placeStops();

  /* ---------- Ribbon wear ---------- */
  const paintWear = () => {
    const w = state.wear || 0, left = Math.round((1 - w) * 100);
    $('wearFill').style.width = left + '%';
    $('wearFill').style.opacity = (1 - .62 * Math.pow(w, 1.2)).toFixed(2);
    $('wearNote').textContent = w < .02 ? 'fresh' : w >= .98 ? 'spent' : `${left}% left`;
    $('panelL').classList.toggle('worn', w > .7);
  };
  $('ribbonBtn').addEventListener('click', () => {
    state.wear = 0; save(); paintWear();
    document.querySelectorAll('.spool').forEach(sp => { sp.classList.remove('spin'); void sp.offsetWidth; sp.classList.add('spin'); });
    sfx.back(); setTimeout(() => sfx.back(), 120);
    toast('New ribbon fitted. Good dark ink again.');
    input.focus({ preventScroll: true });
  });
  paintWear();
  let wearShown = Math.floor((state.wear || 0) * 100);
  const wearTick = () => { const n = Math.floor((state.wear || 0) * 100); if (n !== wearShown) { wearShown = n; paintWear();
    if (n === 70) toast('The ribbon is getting faint. Fit a new one under Ribbon.'); } };
  setInterval(wearTick, 1500);
  $('sheetBtn').addEventListener('click', () => { newSheet(); input.focus(); });   // nothing is lost: the old page goes to the drawer
  $('faceBtn').addEventListener('click', () => { state.face = (state.face + 1) % FACES.length; applySettings(); save(); });
  $('inkBtn').addEventListener('click', () => { state.ink = (state.ink + 1) % INKS.length; applySettings(); save(); });
  // Sound spec cycles Soft -> Loud -> Silent; the grille is a quick on/off
  const cycleSound = () => {
    if (!state.sound) { state.sound = true; state.loud = false; }
    else if (!state.loud) state.loud = true;
    else { state.sound = false; state.loud = false; }
    applySettings(); save(); toast(!state.sound ? 'Sound off.' : state.loud ? 'Sound: loud.' : 'Sound: soft.');
  };
  const toggleSound = () => { state.sound = !state.sound; applySettings(); save(); toast(state.sound ? 'Sound on.' : 'Sound off.'); };
  $('soundBtn').addEventListener('click', cycleSound);
  // (the speaker grille was removed in the realistic redesign; Sound spec still toggles)

  // a small footer for saved pages, like the printer's line at the foot of a sheet
  const pageStamp = (text, at = Date.now()) => { const w = countWords(text); return `Margin · ${w} ${w === 1 ? 'word' : 'words'} · ${new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`; };
  const withStamp = text => text.replace(/\s+$/, '') + '\n\n\n— ' + pageStamp(text) + '\n';
  function download() {
    const blob = new Blob([withStamp(state.text)], { type: 'text/plain' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'margin-page.txt' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Page saved as margin-page.txt');
  }
  $('saveBtn').addEventListener('click', download);

  /* ---------- Top bar hides over the machine (it needs the full height) ---------- */
  const root = document.documentElement;
  let deskInView = false, peek = false, lastY = scrollY;
  const noHover = matchMedia('(hover: none)');            // phones/tablets: no mouse to peek with, so keep it shown
  const updateBar = () => root.classList.toggle('bar-hidden', deskInView && !peek && $('shortcuts').hidden && !noHover.matches && !root.classList.contains('stacked'));
  if (noHover.matches) { const h = document.querySelector('#machine .hint'); if (h) h.textContent = 'tap the keys to type'; }
  new IntersectionObserver(([e]) => { deskInView = e.intersectionRatio > 0.6; updateBar(); }, { threshold: [0, .6, 1] }).observe(desk);
  addEventListener('mousemove', e => {                     // mouse near the top edge brings it back
    const p = e.clientY < 70;
    if (p !== peek) { peek = p; updateBar(); }
  });
  addEventListener('scroll', () => {                       // scrolling up brings it back too
    if (scrollY < lastY - 4) { peek = true; updateBar(); }
    else if (scrollY > lastY + 4) { peek = false; updateBar(); }
    lastY = scrollY;
  }, { passive: true });

  /* ---------- Top bar: the red carriage pointer slides to the link you point at ---------- */
  (() => {
    const nav = document.getElementById('nav'), ptr = nav.querySelector('.tpointer');
    const links = [...nav.querySelectorAll('.tlink, .tkeycap')];
    const home = nav.querySelector('.tlink[aria-current="page"]');
    const go = el => {
      if (!el || !el.offsetParent) { ptr.style.opacity = 0; return; }
      const n = nav.getBoundingClientRect(), r = el.getBoundingClientRect(), z = n.width / nav.offsetWidth || 1;
      ptr.style.left = (r.left + r.width / 2 - n.left) / z + 'px'; ptr.style.opacity = 1;
    };
    const reset = () => { ptr.classList.add('instant'); go(home); void ptr.offsetWidth; ptr.classList.remove('instant'); };
    links.forEach(l => { l.addEventListener('mouseenter', () => go(l)); l.addEventListener('focus', () => go(l)); });
    nav.addEventListener('mouseleave', () => go(home));
    nav.addEventListener('focusout', e => { if (!nav.contains(e.relatedTarget)) go(home); });
    addEventListener('resize', reset);
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(reset);
    reset();
  })();

  /* ---------- Replay: the page typed again, keystroke by keystroke, with sound ---------- */
  const SPEEDS = [1, 2, 4];
  let replaySpeed = 0;
  const canReplay = p => !!(p && p.log && p.log.length);
  const stopReplay = done => {
    if (!replaying) return;
    clearTimeout(replaying.timer);
    const r = replaying; replaying = null;
    state.page = r.real; lastRow = state.page.row;
    machine.classList.remove('replaying'); $('replayBar').hidden = true;
    paintFeed(false); render();
    if (r.onEnd) r.onEnd(done);
  };
  const applyOp = ([, kind, row, col, a, b, c]) => {
    const P = state.page, prevCol = P.col, prevRow = P.row;
    if (kind === 'k') {
      const key = `${row},${col}`;
      (P.cells[key] ||= []).push([a, b, c]); if (P.cells[key].length > 4) P.cells[key].shift();
      P.row = row; P.col = col + 1;
      if (col < bellCol() && col + 1 >= bellCol()) sfx.bell();
      sfx.key(a); strike(a); press(keyEls[a.toLowerCase()] || keyEls[SHIFTED[a]]);
    } else if (kind === 's') { P.row = row; P.col = col + 1; sfx.space(); press(keyEls[' ']); }
    else if (kind === 'w') { const key = `${row},${col}`; delete P.cells[key]; P.wo[key] = 1; P.row = row; P.col = col; sfx.back(); setTimeout(() => sfx.space(), 60); }
    else if (kind === 'p') {
      P.row = row; P.col = col;
      if (a === 'r') { carriageReturn(Math.abs(prevCol - col)); press(keyEls.Enter); }
      else if (a === 'u') { turnKnob(row > prevRow ? 1 : -1); sfx.back(); }
      else if (a === 't') sfx.space();
      else { sfx.back(); press(keyEls.Backspace); }
    }
    render();
  };
  const startReplay = (page, { label = 'Replaying this page', onEnd } = {}) => {
    if (!canReplay(page)) { toast('Nothing to replay yet. Everything you type from now on is recorded.'); return; }
    if (replaying) stopReplay(false);
    if (pulling) return;
    try { audio(); } catch {}
    const b = page.logBase || { cells: {}, wo: {}, row: page.log[0][2], col: page.log[0][3] };
    const P = { cells: clone(b.cells), wo: clone(b.wo), row: b.row, col: b.col };
    replaying = { real: state.page, log: page.log, i: 0, timer: 0, onEnd };
    state.page = P; lastRow = P.row;
    machine.classList.add('replaying');
    $('replayBar').hidden = false; $('replayLabel').textContent = label; $('replayFill').style.width = '0%';
    $('replaySpeed').textContent = SPEEDS[replaySpeed] + '×';
    paintFeed(false); render();
    const next = () => {
      const r = replaying; if (!r) return;
      if (r.i >= r.log.length) { r.timer = setTimeout(() => stopReplay(true), 1400); return; }
      const op = r.log[r.i];
      const wait = r.i ? Math.max(28, Math.min(900, op[0])) / SPEEDS[replaySpeed] : 500;
      r.timer = setTimeout(() => {
        if (replaying !== r) return;
        applyOp(op); r.i++;
        $('replayFill').style.width = (r.i / r.log.length * 100).toFixed(1) + '%';
        next();
      }, wait);
    };
    next();
  };
  $('replayStop').addEventListener('click', () => stopReplay(false));
  $('replaySpeed').addEventListener('click', () => { replaySpeed = (replaySpeed + 1) % SPEEDS.length; $('replaySpeed').textContent = SPEEDS[replaySpeed] + '×'; });
  $('replayBtn').addEventListener('click', () => {
    if (replaying) { stopReplay(false); return; }
    startReplay(state.page, { onEnd: done => { if (done) toast('That is how this page was typed.'); } });
  });

  /* ---------- The sheet as a picture or a PDF: real ink, real paper ---------- */
  const PAPER_COLORS = ['#FBFAF5', '#FFFFFF', '#FAF0BD', '#FDFDFB', '#FCF4EC'];
  let grainTile = null;
  const grain = () => {                           // a small tile of paper fibre and tooth
    if (grainTile) return grainTile;
    const t = document.createElement('canvas'); t.width = t.height = 160;
    const g = t.getContext('2d'), d = g.createImageData(160, 160);
    for (let i = 0; i < d.data.length; i += 4) { const v = 120 + Math.random() * 135; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    g.globalAlpha = .18; g.strokeStyle = '#6E6250'; g.lineWidth = .5;
    for (let i = 0; i < 30; i++) { const x = Math.random() * 160, y = Math.random() * 160, a = Math.random() * Math.PI; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6 + 2, x + Math.cos(a) * 12, y + Math.sin(a) * 12); g.stroke(); }
    return (grainTile = t);
  };
  const sheetCanvas = async (page, { face = state.face, paper = state.paper, scale = 6, backdrop = true, footer = false } = {}) => {
    const fam = FACES[face] || FACES[0], S = scale;
    try { await document.fonts.load(`${6 * S}px "${fam}"`); } catch {}
    let maxRow = 0;
    for (const k of Object.keys(page.cells).concat(Object.keys(page.wo || {}))) maxRow = Math.max(maxRow, +k.split(',')[0]);
    const W = 160, top = 24, left = (paper === 2 || paper === 3) ? 12 : 11;   // design px, the same as the sheet in the machine
    const H = Math.max(W * 11 / 8.5, top + (maxRow + 2) * UNIT + 26);
    const cv = document.createElement('canvas'); cv.width = Math.round(W * S); cv.height = Math.round(H * S);
    const g = cv.getContext('2d');
    g.setTransform(S, 0, 0, S, 0, 0);
    // the paper, its stock and its ruling
    if (paper === 4) {                                   // scalloped: a dark desk shows in the dips, everything after stays on the paper
      if (backdrop) { g.fillStyle = '#3E3B37'; g.fillRect(0, 0, W, H); }
      g.clip(new Path2D(scallopPath(W, H)));
    }
    g.fillStyle = PAPER_COLORS[paper] || PAPER_COLORS[0]; g.fillRect(0, 0, W, H);
    if (paper === 2 || paper === 3) {
      g.fillStyle = 'rgba(74,112,170,.32)';
      for (let y = top + 7.8; y < H - 4; y += 7.8) g.fillRect(0, y, W, .3);
      if (paper === 2) { g.fillStyle = 'rgba(196,64,52,.55)'; g.fillRect(7, 0, .35, H); g.fillRect(8.25, 0, .35, H); }
    }
    // correction tape
    for (const k in page.wo || {}) {
      const [r, c] = k.split(',').map(Number);
      g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(left + c * CW - .5, top + r * UNIT + 1.1, CW + 1, 6.4);
      g.fillStyle = '#FFFFFB'; g.fillRect(left + c * CW - .3, top + r * UNIT + 1.2, CW + .6, 6);
    }
    // the ink, struck letter by letter, on its own layer
    const ink = document.createElement('canvas'); ink.width = cv.width; ink.height = cv.height;
    const t = ink.getContext('2d');
    t.setTransform(S, 0, 0, S, 0, 0);
    t.font = `6px "${fam}", "Courier New", monospace`; t.textAlign = 'center'; t.textBaseline = 'middle';
    for (const k in page.cells) {
      const [r, c] = k.split(',').map(Number);
      page.cells[k].forEach(([ch, inkI, amt], j) => {
        const r1 = rnd(r * 3 + j, c), r2 = rnd(c + j * 5, r + 7);
        t.globalAlpha = amt != null ? amt * (.9 + r1 * .1) : .78 + r1 * .22;
        t.fillStyle = (INKS[inkI] || INKS[0])[1];
        t.fillText(ch, left + c * CW + CW / 2 + (r2 - .5) * .5, top + r * UNIT + 4.1 + (r1 - .5) * .7);
      });
    }
    // ribbon texture: ink never covers evenly
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalAlpha = 1; t.globalCompositeOperation = 'destination-out';
    const n = Math.round(cv.width * cv.height / 70);
    for (let i = 0; i < n; i++) { t.fillStyle = `rgba(0,0,0,${(Math.random() * .6).toFixed(2)})`; t.fillRect(Math.random() * cv.width, Math.random() * cv.height, 1 + Math.random() * S * .25, 1 + Math.random() * S * .25); }
    // press it into the paper: a soft bleed, then the ink itself
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = .35; g.filter = `blur(${(S * .22).toFixed(2)}px)`; g.drawImage(ink, 0, 0);
    g.filter = 'none'; g.globalAlpha = 1; g.globalCompositeOperation = 'multiply'; g.drawImage(ink, 0, 0);
    // paper grain over everything, and a little light falloff
    g.globalAlpha = .07; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, cv.width, cv.height);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const v = g.createLinearGradient(0, 0, 0, cv.height * .2); v.addColorStop(0, 'rgba(0,0,0,.03)'); v.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = v; g.fillRect(0, 0, cv.width, cv.height * .2);
    if (footer) {                                           // the printer's line at the foot of the sheet
      g.setTransform(S, 0, 0, S, 0, 0);
      g.font = `3.6px "${fam}", "Courier New", monospace`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      if ('letterSpacing' in g) g.letterSpacing = '.5px';
      g.fillStyle = 'rgba(90,84,74,.55)';
      g.fillText(pageStamp(pageToText(page)).toUpperCase(), W / 2, H - (paper === 4 ? 12 : 9));
    }
    return cv;
  };
  const dl = (blob, name) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const stamp = () => new Date().toISOString().slice(0, 10);
  // a one-page PDF holding the sheet as a JPEG (no library needed)
  const pdfFromJpeg = (jpeg, w, h) => {
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    const pw = 612, ph = +(612 * h / w).toFixed(2);
    put('%PDF-1.4\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); put(jpeg); put('\nendstream'); });
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(5, () => put(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    const xref = len;
    put('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(i => String(offs[i]).padStart(10, '0') + ' 00000 n \n').join(''));
    put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  };
  const saveImage = async (page, opts = {}) => {
    toast('Developing the picture…');
    const cv = await sheetCanvas(page, { ...opts, footer: true });
    cv.toBlob(b => { dl(b, `margin-${stamp()}.png`); toast('Saved the sheet as a picture.'); }, 'image/png');
  };
  const savePdf = async (page, opts = {}) => {
    toast('Making the PDF…');
    const cv = await sheetCanvas(page, { ...opts, footer: true });
    const jpg = await new Promise(res => cv.toBlob(res, 'image/jpeg', .93));
    dl(pdfFromJpeg(new Uint8Array(await jpg.arrayBuffer()), cv.width, cv.height), `margin-${stamp()}.pdf`);
    toast('Saved the sheet as a PDF.');
  };
  // the reader shows either the page in the machine or a letter you were sent
  let reading = null;                             // { page, face, paper, from } when a letter is open
  const readerPage = () => reading ? reading.page : state.page;
  const readerOpts = () => reading ? { face: reading.face, paper: reading.paper } : {};
  $('imgBtn').addEventListener('click', () => saveImage(readerPage(), readerOpts()));
  $('pdfBtn').addEventListener('click', () => savePdf(readerPage(), readerOpts()));

  /* ---------- Letters: fold the page into an envelope, send it as a link ---------- */
  const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  const squeeze = async (bytes, how) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(how)).arrayBuffer());
  const packLetter = async obj => {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) return 'z' + b64u(await squeeze(raw, new CompressionStream('deflate-raw')));
    return 'j' + b64u(raw);
  };
  const unpackLetter = async code => {
    const bytes = unb64u(code.slice(1));
    const raw = code[0] === 'z' ? await squeeze(bytes, new DecompressionStream('deflate-raw')) : bytes;
    return JSON.parse(new TextDecoder().decode(raw));
  };
  const letterLink = async (to, from) => {
    const P = state.page;
    const base = { v: 1, to, from, at: Date.now(), face: state.face, paper: state.paper,
      page: { cells: P.cells, wo: P.wo, row: P.row, col: P.col } };
    let code = await packLetter(canReplay(P) ? { ...base, log: P.log, logBase: P.logBase } : base);
    if (code.length > 60000) code = await packLetter(base);            // very long pages travel without their replay
    return location.href.split('#')[0] + '#letter=' + code;
  };

  const envEl = $('envelope'), scene = $('envScene');
  const envBtns = ['envFold', 'envLink', 'envShare', 'envImg', 'envOpen', 'envRead', 'envWatch', 'envReply'];
  const showBtns = (...ids) => envBtns.forEach(id => { $(id).hidden = !ids.includes(id); });
  const envNote = t => { $('envNote').textContent = t || ''; };
  const sceneSet = (...cls) => { scene.className = 'env-scene ' + cls.join(' '); };
  const on = (...c) => scene.classList.add(...c), off = (...c) => scene.classList.remove(...c);
  // each opening of the envelope is a new run; a sequence from an earlier run stops at its next step
  let received = null, lastTo = '', busy = false, run = 0;
  const later = ms => { const my = run; return new Promise((res, rej) => setTimeout(() => (my === run ? res() : rej('stale')), ms)); };
  const quietly = fn => () => fn().catch(e => { if (e !== 'stale') throw e; });
  // the wax: an uneven blob of sealing wax with an embossed M, drawn once and used for both halves of the seal
  (() => {
    const pts = [];
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2, r = 27 + 2.2 * Math.sin(5 * a + 1) + 1.3 * Math.sin(11 * a + 2) + .8 * Math.sin(17 * a);
      pts.push((Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1));
    }
    const svg = `<svg viewBox="-32 -32 64 64"><path d="M${pts.join('L')}Z" fill="url(#wax)"/>
      <path d="M${pts.join('L')}Z" fill="none" stroke="rgba(255,190,170,.25)" stroke-width=".8" transform="translate(-.6 -.8) scale(.94)"/>
      <circle r="18.2" fill="none" stroke="#5E0F09" stroke-width="2.4" opacity=".5"/><circle r="19.6" fill="none" stroke="#F08A78" stroke-width=".6" opacity=".35"/>
      <g class="seal-m"><circle r="16.5" fill="rgba(70,6,3,.25)"/>
        <text x="-.7" y="6.3" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="22" fill="rgba(255,175,155,.55)">M</text>
        <text x=".7" y="7.7" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="22" fill="rgba(40,0,0,.6)">M</text>
        <text x="0" y="7" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="22" fill="#8A1B12">M</text></g></svg>`;
    scene.querySelectorAll('.env-seal .half').forEach(h => { h.innerHTML = svg; });
  })();
  const fillEnvelope = async (page, opts) => {
    const cv = await sheetCanvas(page, { ...opts, scale: 2.4, backdrop: false });
    scene.style.setProperty('--letter', `url(${cv.toDataURL('image/png')})`);
    scene.style.setProperty('--paper-col', PAPER_COLORS[opts.paper ?? state.paper] || PAPER_COLORS[0]);
  };
  const postmark = at => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
  const openLetterSender = async () => {
    if (replaying) stopReplay(false);
    if (noPaper() || !state.text.trim()) { toast('Type your letter first, then fold it into an envelope.'); return; }
    received = null; busy = false; run++;
    $('envTitle').textContent = 'Send as a letter';
    sceneSet('opened');
    $('envTo').readOnly = $('envFrom').readOnly = false;
    $('envTo').value = lastTo; $('envFrom').value = state.from || '';
    $('envDate').textContent = postmark(Date.now());
    showBtns('envFold'); envNote('Fold the page, seal it, address it. You get a link to send.');
    await fillEnvelope(state.page, {});
    openModal(envEl);
  };
  $('letterBtn').addEventListener('click', openLetterSender);
  // turning the envelope over: it lifts off the desk, turns, and settles
  const turnOver = async face => { on('lift'); face ? on('flipped') : off('flipped'); sfx.slide(); await later(980); off('lift'); };
  $('envFold').addEventListener('click', quietly(async () => {
    if (busy) return; busy = true;
    showBtns(); envNote('');
    on('f1'); sfx.crease(); await later(560);                // the bottom third folds up
    on('f2', 'creased'); sfx.crease(); await later(620);     // the top third folds down over it
    on('lifted'); sfx.slide(); await later(480);             // lifted above the opening…
    on('inside', 'tucked'); off('lifted'); await later(720); // …and slipped down into the envelope
    off('opened'); await later(250); sfx.crease(); await later(450);   // the flap comes down
    on('waxed'); sfx.back(); await later(380);               // a drop of sealing wax
    on('sealing'); await later(420); on('sealed'); sfx.seal(); await later(520); off('sealing');   // the brass seal presses the M in
    await later(150);
    await turnOver(true);                                    // turned over to address it
    busy = false;
    showBtns('envLink', 'envImg', ...(navigator.share ? ['envShare'] : []));
    envNote(location.protocol === 'file:' ? 'Write their name and yours. (The link only opens for others once Margin is online, not from a file on this computer.)'
      : 'Write their name and yours, then copy the link and send it. They can open it and watch it being typed.');
    $('envTo').focus({ preventScroll: true });
  }));
  const sendInfo = () => {
    lastTo = $('envTo').value.trim(); state.from = $('envFrom').value.trim(); save();
    return [lastTo, state.from];
  };
  // the post office's mark goes on when it is actually sent
  const postIt = () => { if (scene.classList.contains('posted')) return; $('envDate').textContent = postmark(Date.now()); on('posted'); setTimeout(() => sfx.stamp(), 120); };
  $('envLink').addEventListener('click', async () => {
    const url = await letterLink(...sendInfo());
    postIt();
    try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it in a message or an email.'); envNote('Posted. Anyone with the link can open the letter.'); }
    catch { prompt('Copy this link:', url); }
  });
  $('envShare').addEventListener('click', async () => {
    const [to, from] = sendInfo(), url = await letterLink(to, from);
    postIt();
    try { await navigator.share({ title: from ? `A letter from ${from}` : 'A typed letter', text: to ? `For ${to}: a letter, typed on Margin.` : 'A letter, typed on Margin.', url }); } catch {}
  });
  $('envImg').addEventListener('click', () => { sendInfo(); postIt(); saveImage(state.page); });

  // Receiving: a link with #letter=… is delivered: a sealed, postmarked envelope drops onto the desk
  const openLetterReceived = async letter => {
    received = letter; busy = false; run++;
    $('envTitle').textContent = letter.from ? `A letter from ${letter.from}` : 'A letter for you';
    sceneSet('f1', 'f2', 'creased', 'inside', 'tucked', 'waxed', 'sealed', 'flipped', 'posted', 'still');
    $('envTo').value = letter.to || ''; $('envFrom').value = letter.from || '';
    $('envTo').readOnly = $('envFrom').readOnly = true;
    $('envDate').textContent = postmark(letter.at || Date.now());
    showBtns(); envNote('');
    await fillEnvelope(letter.page, { face: letter.face, paper: letter.paper });
    openModal(envEl);
    on('arrive'); setTimeout(() => sfx.seal(), 650);         // it lands on the desk
    try { await later(1100); } catch { return; }             // (opened again meanwhile)
    off('arrive');
    showBtns('envOpen'); envNote(letter.from ? `Delivered. From ${letter.from}.` : 'Delivered.');
  };
  $('envOpen').addEventListener('click', quietly(async () => {
    if (busy) return; busy = true;
    showBtns(); envNote('');
    await turnOver(false); await later(120);                 // turned over to the seal
    on('broken'); sfx.crack(); await later(560);             // the seal cracks and falls away
    off('waxed', 'sealed', 'broken'); on('opened'); sfx.crease(); await later(680);   // the flap lifts
    on('lifted'); off('tucked'); sfx.slide(); await later(680);   // drawn up out of the envelope…
    off('inside'); off('lifted'); await later(560);          // …and laid in front of it
    off('f2'); sfx.crease(); await later(560);               // unfolded: top, then bottom
    off('f1'); sfx.crease(); await later(560);
    busy = false;
    const r = received;
    showBtns('envRead', ...(canReplay(r.page) || (r.log && r.log.length) ? ['envWatch'] : []), 'envReply');
    envNote(r.from ? `From ${r.from}${r.to ? ' to ' + r.to : ''}.` : '');
  }));
  const letterPage = r => ({ ...r.page, log: r.log, logBase: r.logBase });
  $('envRead').addEventListener('click', async () => {
    const r = received; if (!r) return;
    reading = { page: r.page, face: r.face, paper: r.paper, from: r.from };
    const cv = await sheetCanvas(r.page, { face: r.face, paper: r.paper, scale: 5, backdrop: false });
    $('readPaper').classList.toggle('scallop', r.paper === 4);
    $('readImg').src = cv.toDataURL('image/png');
    $('readImg').hidden = false; $('readText').hidden = true; $('readPaper').classList.add('as-image');
    $('readerTitle').textContent = r.from ? `A letter from ${r.from}` : 'A letter';
    closeModal(envEl); openModal(readerEl); $('readPaper').scrollTop = 0;
  });
  $('envWatch').addEventListener('click', () => {
    const r = received; if (!r) return;
    closeModal(envEl);
    startReplay(letterPage(r), { label: r.from ? `${r.from} typing` : 'Their typing',
      onEnd: () => { toast('Your own page is back in the machine.'); } });
  });
  $('envReply').addEventListener('click', () => {
    const r = received; if (!r) return;
    lastTo = r.from || ''; closeModal(envEl);
    newSheet(true); toast(r.from ? `A fresh sheet is in. Write back to ${r.from}.` : 'A fresh sheet is in. Write back.');
  });
  const checkLetterHash = () => {
    if (!location.hash.startsWith('#letter=')) return;
    const code = location.hash.slice(8);
    history.replaceState(null, '', location.pathname + location.search);
    unpackLetter(code).then(openLetterReceived).catch(() => toast('That letter link is incomplete. Ask them to copy it again.'));
  };
  addEventListener('hashchange', checkLetterHash);
  checkLetterHash();

  /* ---------- Desk lamp ---------- */
  const lampEl = $('lamp');
  const setLamp = (on, quiet) => {
    state.lamp = on; html.classList.toggle('lamp', on); lampEl.setAttribute('aria-pressed', on); save();
    if (!quiet) { lampEl.classList.add('pull'); setTimeout(() => lampEl.classList.remove('pull'), 180); sfx.back(); }
  };
  lampEl.addEventListener('click', () => { setLamp(!state.lamp); input.focus({ preventScroll: true }); });
  lampEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLamp(!state.lamp); } });
  setLamp(state.lamp, true);

  /* ---------- Which machine you hear ---------- */
  const paintMachine = () => { $('machineBtn').textContent = MACHINES[state.machine || 0][0]; };
  $('machineBtn').addEventListener('click', () => {
    state.machine = ((state.machine || 0) + 1) % MACHINES.length; paintMachine(); save();
    try { audio(); buildBody(); } catch {}
    const notes = ['Classic: a mid-century desk machine.', 'Office: a heavy standard machine, deep and solid.', 'Portable: a light travel machine, bright and quick.'];
    toast(notes[state.machine]);
    if (state.sound) { sfx.key('a'); setTimeout(() => sfx.key('s'), 140); setTimeout(() => sfx.space(), 280); }
  });
  paintMachine();

  /* ---------- Night mode ---------- */
  const nightBtn = $('nightBtn');
  const setNight = on => {
    state.night = on;
    document.documentElement.classList.toggle('night', on);
    nightBtn.title = on ? 'Day mode (Ctrl+J)' : 'Night mode (Ctrl+J)'; nightBtn.setAttribute('aria-label', on ? 'Day mode' : 'Night mode');
    nightBtn.setAttribute('aria-pressed', on);
    save();
  };
  setNight(!!store.night);
  nightBtn.addEventListener('click', () => setNight(!state.night));

  /* ---------- Shortcuts popover ---------- */
  const pop = $('shortcuts'), popBtn = $('shortcutsBtn');
  const showPop = open => { pop.hidden = !open; popBtn.setAttribute('aria-expanded', open); };
  popBtn.addEventListener('click', e => { e.stopPropagation(); showPop(pop.hidden); });
  document.addEventListener('click', e => { if (!pop.hidden && !pop.contains(e.target)) showPop(false); });

  // Global shortcuts (work while typing too)
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setNight(!state.night); }
    if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); setFocus(!html.classList.contains('focus')); return; }
    if (e.key === 'Escape' && replaying && !openModalEl()) { e.preventDefault(); stopReplay(false); return; }
    if (e.key === 'Escape') {
      const m = openModalEl();
      if (m) { e.preventDefault(); closeModal(m); return; }
      if (html.classList.contains('focus')) { setFocus(false); return; }
      showPop(false); input.blur();
    }
  }, true);

  /* ---------- Subtle tilt toward the cursor ---------- */
  const tilt = $('tilt');
  if (matchMedia('(hover: hover)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    addEventListener('mousemove', e => {
      const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
      tilt.style.transform = `perspective(900px) rotateY(${x * 4}deg) rotateX(${-y * 2.5}deg)`;
    });
    document.documentElement.addEventListener('mouseleave', () => { tilt.style.transform = ''; });
  }

  /* ---------- Toast ---------- */
  const t = $('toast'); let tt;
  function toast(msg) {
    t.textContent = msg;
    t.classList.remove('opacity-0', 'translate-y-3');
    clearTimeout(tt);
    tt = setTimeout(() => t.classList.add('opacity-0', 'translate-y-3'), 2200);
  }
})();
