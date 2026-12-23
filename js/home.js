(() => {
  const $ = id => document.getElementById(id);

  /* ---------- Fit the stage to the screen ---------- */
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

  /* ---------- Settings shared with the typewriter page ---------- */
  const store = (() => { try { return JSON.parse(localStorage.getItem('margin') || '{}'); } catch { return {}; } })();
  const save = () => { try { localStorage.setItem('margin', JSON.stringify(store)); } catch {} };

  /* ---------- Hero sheet types itself (silent) ---------- */
  (() => {
    const el = $('heroType'), msg = 'Dear reader,\n\nThe page is blank.\nThe ribbon is fresh.\nNo one is watching.\n\nYour move.';
    const caret = '<span class="hero-caret"></span>';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = msg + caret; return; }
    let i = 0; el.innerHTML = caret;
    const step = () => {
      if (i >= msg.length) return;
      const c = msg[i++];
      el.textContent = msg.slice(0, i); el.insertAdjacentHTML('beforeend', caret);
      setTimeout(step, c === '\n' ? 420 : c === ' ' ? 90 : 45 + Math.random() * 70);
    };
    setTimeout(step, 1400);
  })();

  /* ---------- Top bar: the red carriage pointer slides to the link you point at ---------- */
  (() => {
    const nav = document.getElementById('nav'), ptr = nav.querySelector('.tpointer');
    const links = [...nav.querySelectorAll('.navlogo, .tlink, .tkeycap, .navcta')];
    const home = nav.querySelector('.navlogo span');      // at rest the carriage sits at the left margin, under the name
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

  /* ---------- Night mode ---------- */
  const nightBtn = $('nightBtn');
  const setNight = on => {
    store.night = on; save();
    document.documentElement.classList.toggle('night', on);
    nightBtn.title = on ? 'Day mode (Ctrl+J)' : 'Night mode (Ctrl+J)'; nightBtn.setAttribute('aria-label', on ? 'Day mode' : 'Night mode');
    nightBtn.setAttribute('aria-pressed', on);
  };
  setNight(!!store.night);
  nightBtn.addEventListener('click', () => setNight(!store.night));
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setNight(!store.night); }
  });
})();
