/**
 * Plugin SDK source code — injected into plugin iframe srcdoc.
 * Provides a postMessage-based RPC interface for plugins to communicate with the host.
 *
 * API surface (inside plugin):
 *   const plugin = eduskript.init()
 *   plugin.onReady(({ config, data, theme }) => { ... })
 *   plugin.onThemeChange((theme) => { ... })
 *   plugin.onDataChanged((data) => { ... })
 *   await plugin.getData()
 *   await plugin.setData(data)
 *   await plugin.publish({ score: 120 })   // share="…" stores it in a list; points="N" keeps it for grading (capped to N)
 *   await plugin.publish({ score: 120 }, payload)   // payload: small JSON for the class, optional
 *   await plugin.getResults({ value: 'score', limit: 10, payload: true })
 *   await plugin.setShared(value)          // site owner only: one state for the whole class
 *   plugin.capturePointer(true)            // drawing surface: pen strokes over the plugin go to it, not to the page annotations
 *   plugin.onResultsChanged(({ shared }) => { ... }) // someone published (shared: false) or the shared state changed
 *   await plugin.readFile('data.json')     // a file of this page's skript, read by the host (fetch is blocked):
 *     // → { name, text, contentType, updatedAt } or { error }. Text only (.json .csv .tsv .txt .js), max 5 MB.
 *     // See plugin-read-file.ts. Standalone /embed (no skript) always returns { error }.
 */
export const PLUGIN_SDK_SOURCE = `
(function() {
  'use strict';

  var _readyCallback = null;
  var _themeCallback = null;
  var _dataChangedCallback = null;
  var _fullscreenCallback = null;
  var _resultsChangedCallback = null;
  var _pointerTarget = null;
  var _pointerDown = { x: 0, y: 0, t: 0 };
  var _pendingRequests = {};
  var _requestId = 0;
  var _readySent = false;

  function sendMessage(msg) {
    window.parent.postMessage(msg, '*');
  }

  // Report uncaught errors to the host: the plugin editor shows them in a
  // banner ("Ask AI to fix"); embeds only log them. Message + line only.
  window.addEventListener('error', function(e) {
    sendMessage({ type: 'plugin:error', message: String(e.message || 'Script error'), line: e.lineno || 0 });
  });
  window.addEventListener('unhandledrejection', function(e) {
    var r = e.reason;
    sendMessage({ type: 'plugin:error', message: String((r && r.message) || r || 'Unhandled promise rejection'), line: 0 });
  });

  // Plugins that never call onReady (plain HTML/JS that ignores the SDK) would
  // otherwise time out in the host as "failed to load". Announce readiness
  // after load in that case; host:init then has no callback and is ignored.
  window.addEventListener('load', function() {
    if (!_readySent) sendMessage({ type: 'plugin:ready' });
  });

  function request(type, payload) {
    return new Promise(function(resolve) {
      var id = ++_requestId;
      _pendingRequests[id] = resolve;
      sendMessage(Object.assign({ type: type, requestId: id }, payload || {}));
    });
  }

  window.addEventListener('message', function(event) {
    var msg = event.data;
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'host:init':
        if (_readyCallback) {
          _readyCallback({ config: msg.config, data: msg.data, theme: msg.theme });
        }
        break;

      case 'host:data':
        if (msg.requestId && _pendingRequests[msg.requestId]) {
          _pendingRequests[msg.requestId](msg.data);
          delete _pendingRequests[msg.requestId];
        }
        break;

      case 'host:dataChanged':
        if (_dataChangedCallback) {
          _dataChangedCallback(msg.data);
        }
        break;

      case 'host:themeChange':
        if (_themeCallback) {
          _themeCallback(msg.theme);
        }
        break;

      case 'host:fullscreenChange':
        if (_fullscreenCallback) {
          _fullscreenCallback(!!msg.isFullscreen);
        }
        break;

      // A gesture the annotation canvas caught over this iframe, replayed as
      // synthetic pointer events on the element under the first point.
      case 'host:pointer': {
        var names = { down: 'pointerdown', move: 'pointermove', up: 'pointerup' };
        if (!names[msg.phase]) break;
        if (msg.phase === 'down') {
          _pointerTarget = document.elementFromPoint(msg.x, msg.y);
          _pointerDown = { x: msg.x, y: msg.y, t: Date.now() };
        }
        if (!_pointerTarget) break;
        _pointerTarget.dispatchEvent(new PointerEvent(names[msg.phase], {
          bubbles: true, cancelable: true, composed: true,
          clientX: msg.x, clientY: msg.y, pointerId: msg.pointerId, pointerType: msg.pointerType,
          pressure: msg.pressure, isPrimary: true, button: 0, buttons: msg.phase === 'up' ? 0 : 1
        }));
        if (msg.phase === 'up') {
          // Synthetic pointer events produce no click. A short gesture that
          // stays within 6 px is a tap: click (and focus) what was hit.
          var tapped = _pointerTarget;
          _pointerTarget = null;
          if (Math.abs(msg.x - _pointerDown.x) < 6 && Math.abs(msg.y - _pointerDown.y) < 6 && Date.now() - _pointerDown.t < 600) {
            if (tapped.focus) tapped.focus();
            if (tapped.click) tapped.click();
          }
        }
        break;
      }

      case 'host:resultsChanged':
        if (_resultsChangedCallback) {
          _resultsChangedCallback({ shared: !!msg.shared });
        }
        break;
    }
  });

  window.eduskript = {
    init: function() {
      return {
        onReady: function(cb) {
          _readyCallback = cb;
          _readySent = true;
          // Tell host we're ready — it will respond with host:init
          sendMessage({ type: 'plugin:ready' });
        },

        onThemeChange: function(cb) {
          _themeCallback = cb;
        },

        onDataChanged: function(cb) {
          _dataChangedCallback = cb;
        },

        getData: function() {
          return request('plugin:getData');
        },

        setData: function(data) {
          sendMessage({ type: 'plugin:setData', data: data });
        },

        publish: function(values, payload) {
          return request('plugin:publish', { values: values, payload: payload });
        },

        setShared: function(value) {
          return request('plugin:setShared', { value: value });
        },

        onResultsChanged: function(cb) {
          _resultsChangedCallback = cb;
        },

        capturePointer: function(on) {
          sendMessage({ type: 'plugin:capturePointer', value: !!on });
        },

        getResults: function(options) {
          return request('plugin:getResults', { options: options || {} });
        },

        readFile: function(name) {
          return request('plugin:readFile', { name: name });
        },

        resize: function(height) {
          sendMessage({ type: 'plugin:resize', height: height });
        },

        requestFullscreen: function() {
          sendMessage({ type: 'plugin:requestFullscreen' });
        },

        exitFullscreen: function() {
          sendMessage({ type: 'plugin:exitFullscreen' });
        },

        onFullscreenChange: function(cb) {
          _fullscreenCallback = cb;
        }
      };
    }
  };
})();

// Forward zoom gestures to host so they don't trigger browser viewport zoom.
// The host's annotation-layer handles zoom via CSS transform on #paper.
(function() {
  // Ctrl+wheel / trackpad pinch (fires as wheel with ctrlKey=true)
  document.addEventListener('wheel', function(e) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    window.parent.postMessage({
      type: 'plugin:zoomWheel',
      deltaY: e.deltaY,
      clientX: e.clientX,
      clientY: e.clientY
    }, '*');
  }, { passive: false });

  // Touch pinch zoom — coalesce via rAF so we send exactly one message per
  // animation frame with the accumulated ratio. Without this, multiple touchmove
  // events per frame each trigger an async postMessage, causing visible stutter.
  var prevDist = 0;
  var pendingRatio = 1;
  var pendingCX = 0;
  var pendingCY = 0;
  var rafId = 0;

  function flushPinch() {
    if (pendingRatio !== 1) {
      window.parent.postMessage({
        type: 'plugin:zoomTouchMove',
        ratio: pendingRatio,
        centerX: pendingCX,
        centerY: pendingCY
      }, '*');
      pendingRatio = 1;
    }
    rafId = 0;
  }

  document.addEventListener('touchstart', function(e) {
    if (e.touches.length >= 2) {
      e.preventDefault();
      // Use screenX/screenY for distance — immune to parent CSS transform changes.
      // clientX/clientY shifts when the parent applies scale(), creating a feedback loop
      // where each zoom-in causes the next frame to measure a phantom zoom-out.
      var dx = e.touches[0].screenX - e.touches[1].screenX;
      var dy = e.touches[0].screenY - e.touches[1].screenY;
      prevDist = Math.sqrt(dx * dx + dy * dy);
      pendingRatio = 1;
    }
  }, { passive: false });

  document.addEventListener('touchmove', function(e) {
    if (e.touches.length >= 2) {
      e.preventDefault();
      var dx = e.touches[0].screenX - e.touches[1].screenX;
      var dy = e.touches[0].screenY - e.touches[1].screenY;
      var dist = Math.sqrt(dx * dx + dy * dy);
      // The second finger can land outside the iframe: the browser keeps
      // routing the gesture here, but there is no touchstart with 2 touches
      // (seen in Chromium). Start the pinch on the first 2-touch touchmove.
      if (!(prevDist > 0)) {
        prevDist = dist;
        pendingRatio = 1;
        return;
      }
      // Accumulate incremental ratio (multiplicative) across touchmoves within one frame
      pendingRatio *= dist / prevDist;
      prevDist = dist;
      // Use screenX/screenY for center too — clientX/clientY is in iframe CSS space
      // which is distorted by the parent's CSS transform
      pendingCX = (e.touches[0].screenX + e.touches[1].screenX) / 2;
      pendingCY = (e.touches[0].screenY + e.touches[1].screenY) / 2;
      if (!rafId) {
        rafId = requestAnimationFrame(flushPinch);
      }
    }
  }, { passive: false });

  document.addEventListener('touchend', function(e) {
    if (e.touches.length < 2) {
      // Flush any pending ratio before ending the gesture
      if (rafId) { cancelAnimationFrame(rafId); flushPinch(); }
      prevDist = 0;
    }
  }, { passive: false });
})();

// Auto-resize: report content height to host whenever layout changes
(function() {
  var lastHeight = 0;
  var timer = null;
  function report() {
    var h = document.documentElement.scrollHeight;
    if (h !== lastHeight && h > 0) {
      lastHeight = h;
      window.parent.postMessage({ type: 'plugin:resize', height: h }, '*');
    }
  }
  if (window.ResizeObserver) {
    new ResizeObserver(function() {
      clearTimeout(timer);
      timer = setTimeout(report, 100);
    }).observe(document.documentElement);
  }
  if (document.readyState === 'complete') report();
  else window.addEventListener('load', report);
})();
`;

/**
 * Wheel deltaY for a synthetic ctrl+wheel that zooms the page by `ratio`.
 * Must invert annotation-layer.tsx handleZoomWheel, which applies
 * `zoom * 1.002 ** -deltaY` (and clamps zoom to 0.5..10, so very large
 * pinches stop at 10). Used by plugin-container.tsx for plugin:zoomTouchMove.
 */
export function pinchRatioToWheelDeltaY(ratio: number): number {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return 0
  return -Math.log(ratio) / Math.log(1.002)
}

/**
 * Content-Security-Policy for plugin iframes.
 * - connect-src 'none': no fetch/XHR/WebSocket (prevents data exfiltration)
 * - script-src: inline + allowlisted CDNs only
 * - default-src 'none': block everything not explicitly allowed
 */
export const PLUGIN_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com blob:",
  "style-src 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "img-src data: blob: https:",
  // Audio/video by URL, e.g. a sound file uploaded to a skript. Same reach as img-src.
  "media-src data: blob: https:",
  "connect-src https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com",
  "worker-src blob:",
].join('; ');

/**
 * Build the full srcdoc HTML for a plugin iframe.
 * Injects CSP meta tag and SDK script before the plugin's own HTML.
 */
/**
 * Build the full srcdoc HTML for a plugin iframe.
 * Injects CSP meta tag, base styles, and SDK script before the plugin's own HTML.
 * Sets color-scheme to match host theme so the browser default background is correct
 * before the plugin's onReady fires.
 */
export function buildPluginSrcdoc(entryHtml: string, theme?: string): string {
  const isDark = theme === 'dark'
  return `<!DOCTYPE html>
<html style="color-scheme:${isDark ? 'dark' : 'light'}" data-theme="${isDark ? 'dark' : 'light'}">
<head>
<meta http-equiv="Content-Security-Policy" content="${PLUGIN_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;padding:0;background:transparent;}</style>
<script>${PLUGIN_SDK_SOURCE}</script>
</head>
<body>
${entryHtml}
</body>
</html>`;
}

/**
 * Standalone SDK — drop-in replacement for the iframe-host SDK above, used when the
 * plugin is served as the top-level document of /embed/[owner]/[slug] (e.g. iframed
 * into exam.net). There is no eduskript host here, so we resolve config and theme
 * from URL query params and persist setData/getData to localStorage. The
 * `window.eduskript.init()` API surface is identical so plugins work unchanged.
 *
 * Reserved query params: `theme` (light|dark, overrides prefers-color-scheme) and
 * `id` (instance id used to namespace localStorage). Everything else flows into
 * the plugin's `config`.
 *
 * Theme resolution, in priority order:
 *   1. Manual toggle choice (only offered/read when top-level — see isTopLevel below)
 *   2. `?theme=` query param (set by whoever embeds this page, e.g. cross-site iframe)
 *   3. prefers-color-scheme
 * When top-level (accessed directly, not inside any iframe — including eduskript's
 * own <plugin> embed) a floating toggle button is injected so the visitor can pick a
 * theme independent of their OS setting. Non-top-level (embedded anywhere, including
 * eduskript.org) never shows the toggle: an eduskript embed drives theme itself via
 * postMessage (see PLUGIN_SDK_SOURCE), a third-party embed drives it via ?theme=.
 */
export const PLUGIN_STANDALONE_SDK_SOURCE = `
(function() {
  'use strict';

  var isTopLevel = (function() {
    try { return window.top === window.self; } catch (e) { return true; }
  })();

  var url = new URL(window.location.href);
  var config = {};
  var explicitTheme = null;
  var instanceId = 'default';
  url.searchParams.forEach(function(value, key) {
    if (key === 'theme') {
      if (value === 'dark' || value === 'light') explicitTheme = value;
    } else if (key === 'id') {
      instanceId = value;
    } else {
      config[key] = value;
    }
  });

  var THEME_STORAGE_KEY = 'eduskript-embed-theme';
  var manualTheme = null;
  if (isTopLevel) {
    try {
      var storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (storedTheme === 'dark' || storedTheme === 'light') manualTheme = storedTheme;
    } catch (e) { /* localStorage unavailable */ }
  }

  function currentTheme() {
    if (manualTheme) return manualTheme;
    if (explicitTheme) return explicitTheme;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  }

  function applyColorScheme() {
    var theme = currentTheme();
    document.documentElement.style.colorScheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
  }
  applyColorScheme();

  var storageKey = 'eduskript-plugin:' + window.location.pathname + ':' + instanceId;
  var data = null;
  try {
    var raw = localStorage.getItem(storageKey);
    if (raw) data = JSON.parse(raw);
  } catch (e) { /* localStorage unavailable or parse error — start with null */ }

  var _themeCallback = null;
  var _dataChangedCallback = null;
  var _fullscreenCallback = null;

  function setManualTheme(theme) {
    manualTheme = theme;
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (e) { /* quota / private mode */ }
    applyColorScheme();
    if (_themeCallback) _themeCallback(theme);
    updateToggleButton();
  }

  var toggleButton = null;
  function updateToggleButton() {
    if (!toggleButton) return;
    var theme = currentTheme();
    toggleButton.textContent = theme === 'dark' ? '\\u2600\\uFE0F' : '\\u{1F319}';
    toggleButton.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    toggleButton.title = toggleButton.getAttribute('aria-label');
  }

  function mountToggleButton() {
    toggleButton = document.createElement('button');
    toggleButton.className = 'eduskript-theme-toggle';
    toggleButton.type = 'button';
    toggleButton.addEventListener('click', function() {
      setManualTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    });
    updateToggleButton();
    document.body.appendChild(toggleButton);
  }

  if (isTopLevel) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountToggleButton);
    } else {
      mountToggleButton();
    }
  }

  // Track prefers-color-scheme changes when theme isn't pinned manually or via URL.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var mqHandler = function() {
      if (!manualTheme && !explicitTheme) {
        applyColorScheme();
        if (_themeCallback) _themeCallback(currentTheme());
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', mqHandler);
    else if (mq.addListener) mq.addListener(mqHandler);
  }

  // Cross-tab sync via storage event.
  window.addEventListener('storage', function(e) {
    if (e.key !== storageKey) return;
    try {
      data = e.newValue ? JSON.parse(e.newValue) : null;
    } catch (err) { data = null; }
    if (_dataChangedCallback) _dataChangedCallback(data);
  });

  document.addEventListener('fullscreenchange', function() {
    if (_fullscreenCallback) _fullscreenCallback(!!document.fullscreenElement);
  });

  window.eduskript = {
    init: function() {
      return {
        onReady: function(cb) {
          // Defer one tick so plugin can register other handlers first.
          setTimeout(function() {
            cb({ config: config, data: data, theme: currentTheme() });
          }, 0);
        },
        onThemeChange: function(cb) { _themeCallback = cb; },
        onDataChanged: function(cb) { _dataChangedCallback = cb; },
        getData: function() { return Promise.resolve(data); },
        setData: function(next) {
          data = next;
          try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch (e) { /* quota / private mode */ }
        },
        resize: function() { /* no-op: we are the page */ },
        readFile: function(name) {
          return Promise.resolve({ error: 'readFile: not available in the standalone embed (no skript). Embed the plugin on a skript page to read "' + name + '".' });
        },
        requestFullscreen: function() {
          var el = document.documentElement;
          if (el.requestFullscreen) el.requestFullscreen().catch(function(){});
        },
        exitFullscreen: function() {
          if (document.fullscreenElement) document.exitFullscreen().catch(function(){});
        },
        onFullscreenChange: function(cb) { _fullscreenCallback = cb; }
      };
    }
  };
})();
`;

/**
 * HTML escape for inserting plain text into HTML attribute / element contexts.
 * Used for <title> in the standalone embed — the plugin's own entryHtml is trusted
 * (only the author can write it) and is inlined as-is.
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Build the full standalone HTML document served at /embed/[owner]/[slug].
 * Unlike buildPluginSrcdoc, this is the *whole page* — no React shell, no Next.js
 * Providers (no SessionProvider → no NextAuth cookies blocked in cross-site iframes),
 * no iframe wrapper. Just the plugin's HTML wrapped with the standalone SDK.
 */
export function buildStandaloneEmbedHtml(entryHtml: string, name: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PLUGIN_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(name)}</title>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;}
.eduskript-theme-toggle{position:fixed;bottom:12px;right:12px;z-index:2147483647;width:36px;height:36px;border-radius:50%;border:1px solid rgba(128,128,128,0.4);background:canvas;color:canvastext;font-size:16px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.3);}
.eduskript-theme-toggle:hover{filter:brightness(1.1);}
</style>
<script>${PLUGIN_STANDALONE_SDK_SOURCE}</script>
</head>
<body>
${entryHtml}
</body>
</html>`;
}
