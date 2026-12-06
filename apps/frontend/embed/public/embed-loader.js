/*!
 * DIWA AI Agents — chat widget loader.
 * Plain ES2017, no dependencies, no build step.
 *
 *   <script src="https://EMBED_APP/embed-loader.js" data-agent-id="AGENT_ID" data-api-url="https://API/api" defer></script>
 *
 * or programmatically: Diwa.init({ agentId, apiUrl, deployment, position, autoOpen }).
 * Protocol: docs/api-contract.md §5.
 */
(function (w, d) {
  'use strict';

  const TAG = '[DIWA]';
  const ownScript = d.currentScript;
  if (!ownScript || !ownScript.src) {
    console.warn(TAG + ' embed-loader.js must be included with a <script src="…"> tag.');
    return;
  }

  // Resolve against the loader itself so development snippets stay in development.
  const EMBED_ORIGIN = new URL(ownScript.src, w.location.href).origin;

  // A second copy of the loader on the page reuses the first one.
  if (w.Diwa && w.Diwa.__diwaLoader) {
    if (ownScript.hasAttribute('data-agent-id')) {
      w.Diwa.init(optionsFromScript(ownScript)).catch(noop);
    }
    return;
  }

  const FRAME_ID = 'diwa-chat-widget';
  const Z_INDEX = '2147483647';
  const MOBILE_MAX_WIDTH = 480; // the open panel goes full-screen at or below this width
  const MAX_FRAME_SIZE = 2000;
  const SESSION_KEY = 'diwa:session:';
  const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
  const DEPLOYMENTS = ['embed', 'portfolio', 'orb'];
  const POSITIONS = ['bottom-right', 'bottom-left'];
  const SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms';
  // Shown (invisibly, not clickable) until the widget reports its launcher size.
  const INITIAL_SIZE = { width: 96, height: 96 };

  /** The single widget on this page, or null. */
  let widget = null;

  function noop() {
    // Session failures have already been reported by init().
  }

  function optionsFromScript(el) {
    const autoOpen = el.getAttribute('data-auto-open');
    return {
      agentId: el.getAttribute('data-agent-id'),
      apiUrl: el.getAttribute('data-api-url'),
      deployment: el.getAttribute('data-deployment') || undefined,
      position: el.getAttribute('data-position') || undefined,
      autoOpen: autoOpen === '' || autoOpen === 'true' || autoOpen === '1',
    };
  }

  function normalizeOptions(o) {
    const options = o || {};
    return {
      agentId: typeof options.agentId === 'string' ? options.agentId.trim() : '',
      apiUrl: typeof options.apiUrl === 'string' ? options.apiUrl.trim().replace(/\/+$/, '') : '',
      deployment: DEPLOYMENTS.indexOf(options.deployment) >= 0 ? options.deployment : 'embed',
      position: POSITIONS.indexOf(options.position) >= 0 ? options.position : null,
      autoOpen: options.autoOpen === true || options.autoOpen === 'true',
    };
  }

  // ---------------------------------------------------------------------------
  // Errors and events
  // ---------------------------------------------------------------------------

  function widgetError(status, code, message) {
    const error = new Error(message);
    error.name = 'DiwaError';
    error.status = status;
    error.code = code;
    return error;
  }

  function emit(name, detail) {
    try {
      w.dispatchEvent(new CustomEvent(name, { detail: detail }));
    } catch (ignored) {
      // Very old browsers without CustomEvent: events are a convenience only.
    }
  }

  /** Warns once with the API message, notifies listeners and returns the error. */
  function report(error) {
    const code = error.code || 'UNKNOWN';
    console.warn(TAG + ' Chat widget not loaded: ' + error.message + ' (' + code + ')');
    emit('diwa:error', { code: code, message: error.message, status: error.status || 0 });
    return error;
  }

  // ---------------------------------------------------------------------------
  // Visitor session
  // ---------------------------------------------------------------------------

  function randomId() {
    const bytes = new Uint8Array(16);
    w.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, (b) => ('0' + b.toString(16)).slice(-2)).join('');
  }

  /** Visitor session id, remembered per agent so conversations group together. */
  function sessionIdFor(agentId) {
    const key = SESSION_KEY + agentId;
    let id;
    try {
      id = w.localStorage.getItem(key);
    } catch (ignored) {
      id = null;
    }
    if (!id || !SESSION_ID_RE.test(id)) {
      id = randomId();
      try {
        w.localStorage.setItem(key, id);
      } catch (ignored) {
        // Storage blocked: the id lives for this page view only.
      }
    }
    return id;
  }

  /**
   * POST {apiUrl}/public/agents/{agentId}/session from the host page, so the browser sends the
   * host's Origin, which the API checks against the agent's allowed domains.
   */
  async function createSession(instance) {
    const opts = instance.options;
    const url = opts.apiUrl + '/public/agents/' + encodeURIComponent(opts.agentId) + '/session';
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ deployment: opts.deployment, sessionId: instance.sessionId }),
      });
    } catch (ignored) {
      throw widgetError(0, 'NETWORK', 'Could not reach the chat service at ' + opts.apiUrl + '.');
    }

    let data;
    try {
      data = await response.json();
    } catch (ignored) {
      data = null;
    }

    if (!response.ok || !data || typeof data.token !== 'string') {
      let message = 'Session request failed (HTTP ' + response.status + ').';
      if (data && data.message) message = Array.isArray(data.message) ? data.message.join(' ') : String(data.message);
      throw widgetError(response.status, (data && data.code) || 'HTTP_' + response.status, message);
    }

    if (typeof data.sessionId === 'string' && SESSION_ID_RE.test(data.sessionId) && data.sessionId !== instance.sessionId) {
      instance.sessionId = data.sessionId;
      try {
        w.localStorage.setItem(SESSION_KEY + opts.agentId, data.sessionId);
      } catch (ignored) {
        // ignore
      }
    }
    return data;
  }

  // ---------------------------------------------------------------------------
  // iframe
  // ---------------------------------------------------------------------------

  function setStyles(el, styles) {
    Object.keys(styles).forEach((name) => el.style.setProperty(name, styles[name], 'important'));
  }

  function reducedMotion() {
    return !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function viewport() {
    const root = d.documentElement;
    return {
      width: (root && root.clientWidth) || w.innerWidth,
      height: w.innerHeight || (root && root.clientHeight),
    };
  }

  function readSize(data) {
    const width = Number(data.width);
    const height = Number(data.height);
    if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) return null;
    return {
      width: Math.min(Math.ceil(width), MAX_FRAME_SIZE),
      height: Math.min(Math.ceil(height), MAX_FRAME_SIZE),
    };
  }

  /** Fits the iframe to the size the widget asked for, clamped to the viewport. */
  function layout(instance, animateSize) {
    const frame = instance.iframe;
    if (!frame) return;
    const size = instance.sizes[instance.state] || INITIAL_SIZE;
    const view = viewport();
    const fullscreen = instance.state === 'open' && view.width <= MOBILE_MAX_WIDTH;
    const side = instance.position === 'bottom-left' ? 'left' : 'right';
    const motion = !reducedMotion();
    const transitions = ['opacity 0.2s ease'];
    if (motion && animateSize && !fullscreen) transitions.push('width 0.2s ease', 'height 0.2s ease');

    setStyles(frame, {
      transition: motion ? transitions.join(', ') : 'none',
      top: fullscreen ? '0' : 'auto',
      bottom: '0',
      left: fullscreen || side === 'left' ? '0' : 'auto',
      right: fullscreen || side === 'right' ? '0' : 'auto',
      width: fullscreen ? '100%' : Math.min(size.width, view.width) + 'px',
      height: fullscreen ? '100%' : Math.min(size.height, view.height) + 'px',
    });
  }

  function mount(instance, session) {
    const agent = session.agent || {};
    const appearance = agent.appearance || {};
    const name = agent.displayName || agent.name || 'AI assistant';
    instance.position =
      instance.options.position || (POSITIONS.indexOf(appearance.position) >= 0 ? appearance.position : 'bottom-right');

    const query = new URLSearchParams();
    query.set('agentId', instance.options.agentId);
    query.set('parentOrigin', w.location.origin);
    query.set('position', instance.position);

    const frame = d.createElement('iframe');
    frame.id = FRAME_ID;
    frame.title = 'Chat with ' + name;
    // The widget also runs voice conversations: microphone in, spoken replies out.
    frame.setAttribute('allow', 'microphone; autoplay; clipboard-write');
    frame.setAttribute('sandbox', SANDBOX);
    frame.setAttribute('aria-label', 'Chat with ' + name);
    // The token travels in the fragment: never sent to servers or in Referer.
    frame.src = EMBED_ORIGIN + '/?' + query.toString() + '#token=' + encodeURIComponent(session.token);

    setStyles(frame, {
      position: 'fixed',
      display: 'block',
      visibility: 'visible',
      border: '0',
      margin: '0',
      padding: '0',
      'min-width': '0',
      'min-height': '0',
      'max-width': '100%',
      'max-height': '100%',
      background: 'transparent',
      'background-color': 'transparent',
      // Must match the widget document's root color-scheme, or browsers paint an opaque backdrop.
      'color-scheme': 'light dark',
      'box-shadow': 'none',
      'border-radius': '0',
      transform: 'none',
      'z-index': Z_INDEX,
      opacity: '0',
      'pointer-events': 'none',
    });

    instance.iframe = frame;
    layout(instance, false);
    d.body.appendChild(frame);
    w.addEventListener('message', instance.onMessage);
    w.addEventListener('resize', instance.onResize);
  }

  function post(instance, message) {
    if (instance.iframe && instance.iframe.contentWindow) {
      instance.iframe.contentWindow.postMessage(message, EMBED_ORIGIN);
    }
  }

  /** DIWA_TOKEN_REQUEST: re-create the session and hand the iframe a fresh token. */
  function renewToken(instance) {
    if (instance.renewing) return;
    instance.renewing = createSession(instance)
      .then((session) => {
        post(instance, { type: 'DIWA_TOKEN', token: session.token, expiresAt: session.expiresAt });
      })
      .catch((error) => {
        console.warn(TAG + ' Could not renew the chat session: ' + error.message);
        post(instance, { type: 'DIWA_ERROR', code: error.code || 'SESSION_FAILED', message: error.message });
      })
      .then(() => {
        instance.renewing = null;
      });
  }

  function createInstance(options) {
    const instance = {
      options: options,
      sessionId: sessionIdFor(options.agentId),
      position: options.position || 'bottom-right',
      iframe: null,
      ready: false,
      pendingOpen: options.autoOpen,
      state: 'closed',
      sizes: { open: null, closed: null },
      renewing: null,
      resizeFrame: 0,
      agentName: null,
      promise: null,
    };

    instance.onMessage = (event) => {
      if (event.origin !== EMBED_ORIGIN || !instance.iframe || event.source !== instance.iframe.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

      switch (data.type) {
        case 'DIWA_READY': {
          instance.sizes.closed = readSize(data) || instance.sizes.closed;
          instance.state = 'closed';
          layout(instance, false);
          setStyles(instance.iframe, { opacity: '1', 'pointer-events': 'auto' });
          const firstReady = !instance.ready;
          instance.ready = true;
          if (firstReady) emit('diwa:ready', { agentId: instance.options.agentId, name: instance.agentName });
          if (instance.pendingOpen) {
            instance.pendingOpen = false;
            post(instance, { type: 'DIWA_OPEN' });
          }
          break;
        }
        case 'DIWA_RESIZE': {
          const state = data.state === 'open' ? 'open' : 'closed';
          instance.sizes[state] = readSize(data) || instance.sizes[state];
          const sameState = state === instance.state;
          instance.state = state;
          // Size changes within a state animate; open/close swaps are instant (the widget animates inside).
          layout(instance, sameState);
          break;
        }
        case 'DIWA_TOKEN_REQUEST':
          renewToken(instance);
          break;
      }
    };

    instance.onResize = () => {
      if (instance.resizeFrame) return;
      instance.resizeFrame = w.requestAnimationFrame(() => {
        instance.resizeFrame = 0;
        layout(instance, false);
      });
    };

    return instance;
  }

  function whenBodyReady() {
    if (d.body) return Promise.resolve();
    return new Promise((resolve) => d.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
  }

  async function start(instance) {
    let session;
    try {
      session = await createSession(instance);
    } catch (error) {
      if (widget === instance) widget = null; // render nothing; init() may be called again
      throw report(error);
    }
    if (widget !== instance) return; // destroyed meanwhile
    await whenBodyReady();
    if (widget !== instance) return;
    instance.agentName = (session.agent && (session.agent.displayName || session.agent.name)) || null;
    mount(instance, session);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  function init(rawOptions) {
    const options = normalizeOptions(rawOptions);
    if (!options.agentId || !options.apiUrl) {
      return Promise.reject(report(widgetError(0, 'INVALID_OPTIONS', 'agentId and apiUrl are required')));
    }
    if (widget) {
      console.warn(TAG + ' A chat widget is already on this page. Call Diwa.destroy() before Diwa.init() to switch agents.');
      return widget.promise;
    }
    const instance = createInstance(options);
    widget = instance;
    instance.promise = start(instance);
    return instance.promise;
  }

  function open() {
    if (!widget) {
      console.warn(TAG + ' Call Diwa.init() before Diwa.open().');
      return;
    }
    if (widget.ready) post(widget, { type: 'DIWA_OPEN' });
    else widget.pendingOpen = true;
  }

  function close() {
    if (!widget) return;
    widget.pendingOpen = false;
    if (widget.ready) post(widget, { type: 'DIWA_CLOSE' });
  }

  function destroy() {
    const instance = widget;
    if (!instance) return;
    widget = null;
    w.removeEventListener('message', instance.onMessage);
    w.removeEventListener('resize', instance.onResize);
    if (instance.resizeFrame) w.cancelAnimationFrame(instance.resizeFrame);
    if (instance.iframe && instance.iframe.parentNode) instance.iframe.parentNode.removeChild(instance.iframe);
    instance.iframe = null;
  }

  const api = { init: init, open: open, close: close, destroy: destroy };
  Object.defineProperty(api, '__diwaLoader', { value: EMBED_ORIGIN });
  w.Diwa = api;

  // Auto-initialise from this script tag's data attributes.
  if (ownScript.hasAttribute('data-agent-id')) {
    init(optionsFromScript(ownScript)).catch(noop); // failures were already reported
  }
})(window, document);
