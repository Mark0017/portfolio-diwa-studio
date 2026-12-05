/*!
 * DIWA AI Agents: voice orb loader (plain ES2017, no build step).
 *
 *   <script src="https://ORB_APP/orb-loader.js" data-agent-id="AGENT_ID"
 *           data-api-url="https://API/api" defer></script>
 *
 * Optional attributes: data-deployment="portfolio", data-position="bottom-left",
 * data-auto-open="true". Without data-agent-id nothing happens until DiwaOrb.init() is called.
 *
 *   window.DiwaOrb = { init(options): Promise<void>, open(), close(), destroy() }
 *   options = { agentId, apiUrl, deployment = 'orb', position?, autoOpen? }
 *
 * init() rejects (after a console warning) when the session cannot be created; nothing is
 * rendered then. The page also receives `diwaorb:ready` and `diwaorb:error` window events.
 * Protocol: docs/api-contract.md §5, message prefix DIWA_ORB_.
 */
(function (w, d) {
  'use strict';

  const PREFIX = 'DIWA_ORB_';
  const FRAME_ID = 'diwa-orb-frame';
  /** Gap between the iframe and the viewport edges, in px. */
  const EDGE = 8;
  /** At or below this viewport width the open panel covers the whole screen. */
  const MOBILE_MAX = 480;
  const STORAGE_PREFIX = 'diwa-orb:session:';
  const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

  const script = d.currentScript || findScript();
  const ORB_ORIGIN = originOf(script && script.src);

  // Loaded twice (e.g. an SPA re-inserting the tag): keep the first API, honour the new tag.
  if (w.DiwaOrb && w.DiwaOrb.__diwaOrb) {
    autoInit(w.DiwaOrb, script);
    return;
  }

  let state = null;
  let generation = 0;
  let layoutFrame = 0;

  async function init(options) {
    let opts;
    try {
      opts = normalise(options);
      if (!ORB_ORIGIN) throw failure(0, 'LOADER_ORIGIN', 'Could not determine where orb-loader.js was loaded from.');
    } catch (error) {
      report(error, options && options.agentId);
      throw error;
    }
    if (state || d.getElementById(FRAME_ID)) {
      console.warn('[DiwaOrb] Already initialised. Call DiwaOrb.destroy() before init() to switch agents.');
      return;
    }

    const gen = ++generation;
    state = {
      gen: gen,
      opts: opts,
      iframe: null,
      agent: null,
      position: 'bottom-right',
      ready: false,
      view: 'closed',
      pendingView: null,
      sizes: { closed: { width: 96, height: 96 }, open: { width: 404, height: 660 } },
      refreshing: null,
      readyTimer: 0,
    };

    let session;
    try {
      session = await createSession(opts);
    } catch (error) {
      if (state && state.gen === gen) state = null;
      report(error, opts.agentId);
      throw error;
    }
    if (!state || state.gen !== gen) return;
    await domReady();
    if (!state || state.gen !== gen) return;
    mount(session);
  }

  function open() {
    if (!state) return;
    if (!state.ready) state.pendingView = 'open';
    else post({ type: PREFIX + 'OPEN' });
  }

  function close() {
    if (!state) return;
    if (!state.ready) state.pendingView = 'closed';
    else post({ type: PREFIX + 'CLOSE' });
  }

  function destroy() {
    generation++;
    const s = state;
    state = null;
    w.removeEventListener('message', onMessage);
    w.removeEventListener('resize', scheduleLayout);
    if (layoutFrame) w.cancelAnimationFrame(layoutFrame);
    layoutFrame = 0;
    if (s) {
      clearTimeout(s.readyTimer);
      if (s.iframe && s.iframe.parentNode) s.iframe.parentNode.removeChild(s.iframe);
    }
  }

  // ------------------------------------------------------------------ session

  async function createSession(opts, skipSaved) {
    const saved = skipSaved ? null : readSessionId(opts.agentId);
    const body = { deployment: opts.deployment };
    if (saved) body.sessionId = saved;

    let res;
    try {
      res = await fetch(opts.apiUrl + '/public/agents/' + encodeURIComponent(opts.agentId) + '/session', {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (networkError) {
      throw failure(0, 'NETWORK', 'The DIWA API could not be reached at ' + opts.apiUrl + '.');
    }

    let data;
    try {
      data = await res.json();
    } catch (parseError) {
      data = null;
    }

    if (!res.ok || !data || typeof data.token !== 'string') {
      // A remembered visitor id the API no longer accepts: forget it and try once without.
      if (res.status === 400 && saved) {
        clearSessionId(opts.agentId);
        return createSession(opts, true);
      }
      let message = data && data.message;
      if (Array.isArray(message)) message = message.join(', ');
      throw failure(res.status, (data && data.code) || null, message ? String(message) : 'Session request failed (HTTP ' + res.status + ').');
    }

    if (typeof data.sessionId === 'string') writeSessionId(opts.agentId, data.sessionId);
    return data;
  }

  function refreshToken() {
    const s = state;
    if (!s || s.refreshing) return;
    const gen = s.gen;
    s.refreshing = createSession(s.opts)
      .then(
        function (session) {
          if (state && state.gen === gen) {
            post({ type: PREFIX + 'TOKEN', token: session.token, expiresAt: session.expiresAt });
          }
        },
        function (error) {
          if (state && state.gen === gen) {
            console.warn('[DiwaOrb] ' + error.message);
            post({ type: PREFIX + 'ERROR', code: error.code || 'SESSION_FAILED', message: error.message });
          }
        },
      )
      .then(function () {
        if (state && state.gen === gen) state.refreshing = null;
      });
  }

  // ------------------------------------------------------------------ iframe

  function mount(session) {
    const s = state;
    const agent = session.agent || {};
    const appearance = agent.appearance || {};
    s.agent = agent;
    s.position = s.opts.position || (appearance.position === 'bottom-left' ? 'bottom-left' : 'bottom-right');

    const iframe = d.createElement('iframe');
    iframe.id = FRAME_ID;
    iframe.title = (agent.displayName || 'AI') + ' voice assistant';
    iframe.allow = 'microphone; autoplay';
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms');
    iframe.setAttribute('allowtransparency', 'true');
    iframe.setAttribute('scrolling', 'no');
    // The token travels in the fragment: never sent to a server or in a Referer header.
    iframe.src =
      ORB_ORIGIN +
      '/?agentId=' + encodeURIComponent(s.opts.agentId) +
      '&parentOrigin=' + encodeURIComponent(w.location.origin) +
      '#token=' + encodeURIComponent(session.token);

    s.iframe = iframe;
    setStyles(iframe, {
      position: 'fixed',
      border: '0',
      margin: '0',
      padding: '0',
      background: 'transparent',
      'color-scheme': 'light dark',
      'z-index': '2147483647',
      overflow: 'hidden',
      'max-width': 'none',
      'max-height': 'none',
      'min-width': '0',
      'min-height': '0',
      'box-shadow': 'none',
      display: 'block',
    });
    layout();

    w.addEventListener('message', onMessage);
    w.addEventListener('resize', scheduleLayout);
    d.body.appendChild(iframe);
    s.readyTimer = setTimeout(function () {
      if (state === s && !s.ready) console.warn('[DiwaOrb] The voice assistant did not finish loading.');
    }, 20000);
  }

  function onMessage(event) {
    const s = state;
    if (!s || !s.iframe || event.source !== s.iframe.contentWindow || event.origin !== ORB_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data.type !== 'string' || data.type.indexOf(PREFIX) !== 0) return;

    switch (data.type) {
      case PREFIX + 'READY': {
        const first = !s.ready;
        s.sizes.closed = readSize(data, s.sizes.closed);
        s.ready = true;
        s.view = 'closed';
        layout();
        if (first) {
          clearTimeout(s.readyTimer);
          dispatch('diwaorb:ready', { agentId: s.opts.agentId, agent: publicInfo(s.agent) });
          const wanted = s.pendingView || (s.opts.autoOpen ? 'open' : null);
          s.pendingView = null;
          if (wanted === 'open') post({ type: PREFIX + 'OPEN' });
        }
        break;
      }
      case PREFIX + 'RESIZE': {
        const view = data.state === 'open' ? 'open' : 'closed';
        s.sizes[view] = readSize(data, s.sizes[view]);
        s.view = view;
        layout();
        break;
      }
      case PREFIX + 'TOKEN_REQUEST':
        refreshToken();
        break;
    }
  }

  function post(message) {
    const s = state;
    if (s && s.iframe && s.iframe.contentWindow) s.iframe.contentWindow.postMessage(message, ORB_ORIGIN);
  }

  function scheduleLayout() {
    if (layoutFrame) return;
    layoutFrame = w.requestAnimationFrame(function () {
      layoutFrame = 0;
      layout();
    });
  }

  /** Positions and sizes the iframe for its current state, clamped to the viewport. */
  function layout() {
    const s = state;
    if (!s || !s.iframe) return;
    const vw = w.innerWidth || d.documentElement.clientWidth;
    const vh = w.innerHeight || d.documentElement.clientHeight;
    const styles = {
      opacity: s.ready ? '1' : '0',
      'pointer-events': s.ready ? 'auto' : 'none',
    };

    if (s.ready && s.view === 'open' && vw <= MOBILE_MAX) {
      styles.top = '0';
      styles.left = '0';
      styles.right = 'auto';
      styles.bottom = 'auto';
      styles.width = '100%';
      styles.height = supportsDvh() ? '100dvh' : '100%';
    } else {
      const size = s.view === 'open' ? s.sizes.open : s.sizes.closed;
      styles.top = 'auto';
      styles.bottom = EDGE + 'px';
      styles.width = clamp(size.width, 1, vw - EDGE * 2) + 'px';
      styles.height = clamp(size.height, 1, vh - EDGE * 2) + 'px';
      if (s.position === 'bottom-left') {
        styles.left = EDGE + 'px';
        styles.right = 'auto';
      } else {
        styles.right = EDGE + 'px';
        styles.left = 'auto';
      }
    }
    setStyles(s.iframe, styles);
  }

  // ------------------------------------------------------------------ helpers

  function normalise(options) {
    const o = options || {};
    const agentId = String(o.agentId || '').trim();
    const apiUrl = String(o.apiUrl || '').trim().replace(/\/+$/, '');
    if (!agentId) throw failure(0, 'INVALID_OPTIONS', 'agentId is required.');
    if (!/^https?:\/\//i.test(apiUrl)) throw failure(0, 'INVALID_OPTIONS', 'apiUrl must be an absolute http(s) URL.');
    const position = o.position === 'bottom-left' || o.position === 'bottom-right' ? o.position : null;
    return {
      agentId: agentId,
      apiUrl: apiUrl,
      // Voice works with orb (and portfolio) sessions only.
      deployment: o.deployment === 'portfolio' ? 'portfolio' : 'orb',
      position: position,
      autoOpen: o.autoOpen === true || o.autoOpen === 'true',
    };
  }

  function autoInit(api, el) {
    if (!el || !el.getAttribute('data-agent-id')) return;
    api
      .init({
        agentId: el.getAttribute('data-agent-id'),
        apiUrl: el.getAttribute('data-api-url'),
        deployment: el.getAttribute('data-deployment') || undefined,
        position: el.getAttribute('data-position') || undefined,
        autoOpen: el.getAttribute('data-auto-open') === 'true',
      })
      .catch(function () {
        /* already reported with console.warn */
      });
  }

  function report(error, agentId) {
    const code = error && error.code ? ' (' + error.code + ')' : '';
    console.warn('[DiwaOrb] ' + (error && error.message ? error.message : 'The voice assistant could not load.') + code);
    dispatch('diwaorb:error', {
      agentId: agentId || null,
      status: error && typeof error.status === 'number' ? error.status : 0,
      code: (error && error.code) || null,
      message: error && error.message ? error.message : 'The voice assistant could not load.',
    });
  }

  function failure(status, code, message) {
    const error = new Error(message);
    error.status = status;
    error.code = code;
    return error;
  }

  function publicInfo(agent) {
    const a = agent || {};
    const appearance = a.appearance || {};
    return {
      id: a.id,
      displayName: a.displayName,
      appearance: {
        position: appearance.position,
        primaryColor: appearance.primaryColor,
        secondaryColor: appearance.secondaryColor,
        orbStyle: appearance.orbStyle,
      },
    };
  }

  function dispatch(name, detail) {
    try {
      w.dispatchEvent(new CustomEvent(name, { detail: detail }));
    } catch (eventError) {
      /* CustomEvent unavailable */
    }
  }

  function readSize(data, fallback) {
    const width = Number(data.width);
    const height = Number(data.height);
    if (!(width > 0 && width < 4000 && height > 0 && height < 4000)) return fallback;
    return { width: Math.ceil(width), height: Math.ceil(height) };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(Math.max(min, max), value));
  }

  function setStyles(el, styles) {
    Object.keys(styles).forEach(function (name) {
      el.style.setProperty(name, styles[name], 'important');
    });
  }

  function supportsDvh() {
    return !!(w.CSS && w.CSS.supports && w.CSS.supports('height', '100dvh'));
  }

  function domReady() {
    if (d.body) return Promise.resolve();
    return new Promise(function (resolve) {
      d.addEventListener('DOMContentLoaded', resolve, { once: true });
    });
  }

  function readSessionId(agentId) {
    try {
      const value = w.localStorage.getItem(STORAGE_PREFIX + agentId);
      return value && SESSION_ID.test(value) ? value : null;
    } catch (storageError) {
      return null;
    }
  }

  function writeSessionId(agentId, sessionId) {
    try {
      if (SESSION_ID.test(sessionId)) w.localStorage.setItem(STORAGE_PREFIX + agentId, sessionId);
    } catch (storageError) {
      /* storage blocked */
    }
  }

  function clearSessionId(agentId) {
    try {
      w.localStorage.removeItem(STORAGE_PREFIX + agentId);
    } catch (storageError) {
      /* storage blocked */
    }
  }

  function findScript() {
    const list = d.querySelectorAll('script[src*="orb-loader"]');
    return list.length ? list[list.length - 1] : null;
  }

  function originOf(src) {
    if (!src) return null;
    try {
      return new URL(src, w.location.href).origin;
    } catch (urlError) {
      return null;
    }
  }

  const api = { init: init, open: open, close: close, destroy: destroy, version: '1.0.0' };
  Object.defineProperty(api, '__diwaOrb', { value: true });
  w.DiwaOrb = api;
  autoInit(api, script);
})(window, document);
