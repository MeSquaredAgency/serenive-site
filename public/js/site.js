/* Serenive Beauty & Spa — site behaviour: header state, mobile menu, gentle reveals, forms. */
(function () {
  var root = document.documentElement;
  var header = document.querySelector('.site-header');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Smooth scrolling for mouse and trackpad. Touch keeps native scrolling; off for reduced motion. */
  var lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new window.Lenis({ lerp: 0.09, wheelMultiplier: 0.9, anchors: { offset: -80 }, autoRaf: true });
  }

  /* Header: transparent over the opening forest band, ivory once the page scrolls past it.
     The threshold is measured on load and resize only, so scrolling never forces a layout. */
  var opener = document.querySelector('.hero, .page-hero');
  var limit = 40, solid = null, queued = false;
  function measure() {
    limit = opener && header ? Math.max(opener.offsetHeight - header.offsetHeight - 20, 40) : 0;
  }
  function updateHeader() {
    queued = false;
    if (!header) return;
    var next = !opener || window.scrollY > limit;
    if (next !== solid) { solid = next; header.classList.toggle('is-solid', next); root.classList.toggle('past-hero', next); }
  }
  measure(); updateHeader();
  window.addEventListener('scroll', function () {
    if (!queued) { queued = true; requestAnimationFrame(updateHeader); }
  }, { passive: true });
  window.addEventListener('resize', function () { measure(); updateHeader(); });

  /* Mobile menu */
  var toggle = document.querySelector('.menu-toggle');
  var sheet = document.getElementById('menu');
  /* While the full-screen menu is open, the page behind it is inert, so keyboard and screen
     reader users stay in the menu (the header stays live for the Close button). */
  var behind = [].slice.call(document.querySelectorAll('.skip-link, main, .site-footer, .book-bar'));
  function setMenu(open) {
    var wasOpen = root.classList.contains('menu-open');
    root.classList.toggle('menu-open', open);
    document.body.classList.toggle('menu-open', open);
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('.menu-toggle__label').textContent = open ? 'Close' : 'Menu';
    }
    if (sheet) {
      if (!open && wasOpen && sheet.contains(document.activeElement) && toggle) toggle.focus();
      sheet.inert = !open;
    }
    behind.forEach(function (el) { el.inert = open; });
    if (lenis) { if (open) lenis.stop(); else lenis.start(); }
  }
  if (toggle && sheet) {
    sheet.inert = true;
    toggle.addEventListener('click', function () { setMenu(!root.classList.contains('menu-open')); });
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root.classList.contains('menu-open')) setMenu(false); });
    /* The menu belongs to the narrow layout (CSS shows the toggle up to 1140px): close it if the
       window widens past that, so the page is never left inert behind a hidden sheet. */
    var wide = window.matchMedia('(min-width: 1141px)');
    var onWide = function () { if (wide.matches && root.classList.contains('menu-open')) setMenu(false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide); else if (wide.addListener) wide.addListener(onWide);
  }

  /* Gentle reveal: only for blocks that start below the fold, so the first view is complete at rest. */
  var blocks = [].slice.call(document.querySelectorAll('[data-reveal]'));
  if (!reduce && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        el.classList.add('reveal-in');
        el.classList.remove('reveal-pending');
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    blocks.forEach(function (el, i) {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.classList.add('reveal-pending');
        el.style.transitionDelay = (el.dataset.reveal ? Number(el.dataset.reveal) : 0) + 'ms';
        io.observe(el);
      }
    });
  }

  /* Forms post to the Worker named in data-endpoint (src/worker.js). A hidden timestamp lets the
     Worker ignore instant, scripted submits. Without an endpoint the form shows a preview message.

     Cloudflare Turnstile: when the Worker has keys set, /api/form-config returns the site key and
     each form gets a Turnstile check. It runs quietly in the background and only shows itself when
     Cloudflare wants the visitor to tick a box. The script loads when a form comes near the screen
     or gets focus, so pages stay light for people who never use the forms. */
  var forms = [].filter.call(document.querySelectorAll('form[data-form]'), function (f) { return f.hasAttribute('data-endpoint'); });
  var turnstileReady = null; // Promise of the turnstile object, or of null when it is off
  function loadTurnstile() {
    if (turnstileReady) return turnstileReady;
    turnstileReady = fetch('/api/form-config', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (cfg) {
        if (!cfg || !cfg.turnstile) return null;
        return new Promise(function (resolve, reject) {
          window.sereniveTurnstileLoaded = function () { resolve({ api: window.turnstile, siteKey: cfg.turnstile }); };
          var s = document.createElement('script');
          s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=sereniveTurnstileLoaded';
          s.async = true; s.defer = true;
          s.onerror = function () { reject(new Error('turnstile')); };
          document.head.appendChild(s);
        });
      })
      .catch(function (err) { return err && err.message === 'turnstile' ? { failed: true } : null; });
    return turnstileReady;
  }
  if (forms.length) {
    var wake = function () { loadTurnstile(); };
    if ('IntersectionObserver' in window) {
      var near = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { near.disconnect(); wake(); }
      }, { rootMargin: '600px 0px' });
      forms.forEach(function (f) { near.observe(f); });
    } else { wake(); }
    forms.forEach(function (f) { f.addEventListener('focusin', wake, { once: true }); });
  }

  [].forEach.call(document.querySelectorAll('form[data-form]'), function (form) {
    var note = form.querySelector('.form-note') || (form.nextElementSibling && form.nextElementSibling.classList.contains('form-note') ? form.nextElementSibling : null);
    var button = form.querySelector('[type="submit"]');
    var stamp = document.createElement('input');
    stamp.type = 'hidden'; stamp.name = 't'; stamp.value = String(Date.now());
    form.appendChild(stamp);
    function say(text, isError) {
      if (!note) return;
      note.textContent = text;
      note.classList.toggle('is-error', !!isError);
    }

    // Turnstile state for this form: a single-use token, and anyone waiting for one.
    var widget = null, token = '', waiting = [];
    function tokenArrived(t) { token = t; waiting.splice(0).forEach(function (fn) { fn(t); }); }
    function setUpTurnstile(ts) {
      if (!ts || ts.failed || widget !== null) return ts;
      var box = document.createElement('div');
      box.className = 'turnstile full';
      // Above the send button where the form has one on its own row, otherwise under the form.
      var spot = form.querySelector('.actions') || note;
      if (spot && spot.parentNode) spot.parentNode.insertBefore(box, spot); else form.appendChild(box);
      widget = ts.api.render(box, {
        sitekey: ts.siteKey,
        action: (form.getAttribute('data-endpoint') || '').split('/').pop(),
        appearance: 'interaction-only',
        theme: 'light',
        size: 'flexible',
        'response-field': false,
        callback: function (t) { box.classList.remove('is-shown'); tokenArrived(t); },
        'before-interactive-callback': function () { box.classList.add('is-shown'); },
        'expired-callback': function () { token = ''; },
        'error-callback': function () { token = ''; return false; }
      });
      return ts;
    }
    if (form.hasAttribute('data-endpoint')) loadTurnstile().then(setUpTurnstile);
    // Resolves with a token, '' when Turnstile is off, or null when it couldn't load or finish.
    function getToken() {
      return loadTurnstile().then(setUpTurnstile).then(function (ts) {
        if (!ts) return '';
        if (ts.failed) return null;
        if (token) return token;
        return new Promise(function (resolve) {
          var timer = setTimeout(function () { resolve(null); }, 30000);
          waiting.push(function (t) { clearTimeout(timer); resolve(t); });
        });
      });
    }
    function spendToken() {
      token = '';
      if (widget !== null && window.turnstile) window.turnstile.reset(widget);
    }

    var busy = false;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var endpoint = form.getAttribute('data-endpoint');
      if (!endpoint) { say(form.getAttribute('data-preview-message') || 'This form is not connected yet.'); return; }
      busy = true;
      if (button) { button.disabled = true; button.setAttribute('aria-disabled', 'true'); }
      say('Sending…');
      getToken()
        .then(function (t) {
          if (t === null) throw new Error('The security check didn’t finish. Please try again, or call us on 08 8182 4682.');
          var body = new FormData(form);
          if (t) body.append('cf-turnstile-response', t);
          return fetch(endpoint, { method: 'POST', body: body, headers: { Accept: 'application/json' } });
        })
        .then(function (r) { return r.json().then(function (data) { return { ok: r.ok && data.ok, data: data }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.data && res.data.error);
          say(form.getAttribute('data-success') || 'Thank you.');
          form.reset();
          stamp.value = String(Date.now());
        })
        .catch(function (err) {
          say((err && err.message) || 'That didn’t go through. Please try again, or email hello@serenive.com.au.', true);
        })
        .then(function () {
          spendToken();
          busy = false;
          if (button) { button.disabled = false; button.removeAttribute('aria-disabled'); }
        });
    });
  });

  /* Booking preview: choosing a treatment highlights it and enables the continue button. */
  var options = [].slice.call(document.querySelectorAll('.booking__option'));
  var next = document.getElementById('booking-continue');
  var chosen = document.getElementById('booking-chosen');
  options.forEach(function (btn) {
    btn.addEventListener('click', function () {
      options.forEach(function (o) { o.setAttribute('aria-pressed', String(o === btn)); });
      if (chosen) chosen.textContent = btn.dataset.name;
      if (next) next.removeAttribute('aria-disabled');
    });
  });
  if (next) next.addEventListener('click', function (e) {
    var url = next.getAttribute('data-square-url');
    if (url) { next.href = url; return; }
    e.preventDefault();
    var note = document.getElementById('booking-note');
    if (note) note.textContent = 'Preview only: choosing a time will open Serenive\u2019s Square booking here once the account is connected.';
  });
  var preselect = (location.hash || '').slice(1);
  options.forEach(function (o) { if (o.dataset.id === preselect) o.click(); });

  /* Manifesto: wrap each word so it can ink in as the statement scrolls through (CSS does the motion).
     The heading keeps its plain sentence as its accessible name. */
  [].forEach.call(document.querySelectorAll('[data-words]'), function (el) {
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    var spans = [];
    (function walk(node) {
      [].slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 3) {
          var frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            var s = document.createElement('span');
            s.className = 'w'; s.setAttribute('aria-hidden', 'true'); s.textContent = part;
            spans.push(s); frag.appendChild(s);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1 && !child.hasAttribute('aria-hidden')) {
          walk(child);
        }
      });
    })(el);
    spans.forEach(function (s, i) { s.style.setProperty('--p', (i / Math.max(spans.length - 1, 1)).toFixed(3)); });
  });

  /* Treatment index: the hovered or focused treatment takes the image stage. */
  var rows = [].slice.call(document.querySelectorAll('.tindex__row'));
  var shots = [].slice.call(document.querySelectorAll('.tindex__shot'));
  var captionNum = document.querySelector('.tindex__caption-num');
  var current = 0;
  function activate(i) {
    if (i === current) return;
    rows.forEach(function (r, k) { r.classList.toggle('is-active', k === i); });
    shots.forEach(function (s, k) {
      s.classList.toggle('was-active', k === current);
      s.classList.toggle('is-active', k === i);
    });
    if (captionNum) captionNum.textContent = (i < 9 ? '0' : '') + (i + 1);
    current = i;
  }
  if (rows.length) {
    rows[0].classList.add('is-active');
    rows.forEach(function (r, i) {
      r.addEventListener('mouseenter', function () { activate(i); });
      r.addEventListener('focus', function () { activate(i); });
    });
  }
  /* On phones the list is a swipe strip: the counter follows the card in view. */
  var strip = document.querySelector('.tindex__list');
  var count = document.querySelector('.tindex__count b');
  if (strip && count && 'IntersectionObserver' in window && window.matchMedia('(max-width: 900px)').matches) {
    var sio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var i = rows.indexOf(entry.target);
        if (i > -1) count.textContent = (i < 9 ? '0' : '') + (i + 1);
      });
    }, { root: strip, threshold: 0.6 });
    rows.forEach(function (r) { sio.observe(r); });
  }

  /* Open now: worked out from the treatment hours in Adelaide time. Mon 9–6, Tue–Thu 9–9, Fri 9–5,
     Sat 9–4, Sun closed. Public holidays are not known here, so the wording stays soft. */
  var HOURS = { 0: null, 1: [9, 18], 2: [9, 21], 3: [9, 21], 4: [9, 21], 5: [9, 17], 6: [9, 16] };
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function clock(h) { var s = h % 12 === 0 ? 12 : h % 12; return s + (h < 12 ? 'am' : 'pm'); }
  function openStatus(now) {
    var parts = {};
    new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Adelaide', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(now).forEach(function (p) { parts[p.type] = p.value; });
    var day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
    var t = Number(parts.hour) + Number(parts.minute) / 60;
    var today = HOURS[day];
    if (today && t >= today[0] && t < today[1]) {
      return { open: true, text: today[1] - t <= 1 ? 'Open now · closes soon, ' + clock(today[1]) : 'Open now · until ' + clock(today[1]) };
    }
    if (today && t < today[0]) return { open: false, text: 'Opens today at ' + clock(today[0]) };
    for (var i = 1; i <= 7; i++) {
      var d = (day + i) % 7;
      if (HOURS[d]) return { open: false, text: 'Opens ' + (i === 1 ? 'tomorrow' : DAYS[d]) + ' at ' + clock(HOURS[d][0]) };
    }
    return { open: false, text: '' };
  }
  var statusEls = [].slice.call(document.querySelectorAll('[data-open-status]'));
  function paintStatus() {
    var s;
    try { s = openStatus(new Date()); } catch (e) { return; }
    statusEls.forEach(function (el) {
      if (!s.text) { el.textContent = el.getAttribute('data-open-fallback') || ''; return; }
      el.textContent = s.text;
      el.classList.toggle('is-open', s.open);
      el.classList.add('has-status');
      el.hidden = false;
    });
  }
  if (statusEls.length) { paintStatus(); setInterval(paintStatus, 60000); }

  var year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
})();
