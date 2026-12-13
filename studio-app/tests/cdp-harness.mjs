import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export async function findBrowserExecutable() {
  const candidates = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const pwDir = path.join(localAppData, 'ms-playwright');
    const dirs = await fs.readdir(pwDir).catch(() => []);
    for (const d of dirs.sort().reverse()) {
      if (d.startsWith('chromium-')) {
        candidates.push(path.join(pwDir, d, 'chrome-win64', 'chrome.exe'));
        candidates.push(path.join(pwDir, d, 'chrome-linux', 'chrome'));
      }
    }
  }
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }

  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // continue
    }
  }
  return null;
}

function buildHostPageHtml(openStudioArgs) {
  const initArgsJson = JSON.stringify(openStudioArgs || {});
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>MCP Studio E2E Host</title>
  <style>html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }</style>
</head>
<body>
  <iframe id="studioFrame" src="/app.html" style="width:100vw;height:100vh;border:none;"></iframe>
  <script>
    window.__hostReady = false;
    window.__sentMessages = [];
    window.__auxOpened = [];
    const frame = document.getElementById('studioFrame');

    async function callHostTool(name, args) {
      const resp = await fetch('/api/tool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args || {} }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || ('HTTP ' + resp.status));
      }
      return resp.json();
    }

    window.addEventListener('message', async (ev) => {
      const msg = ev.data;
      if (!msg || msg.jsonrpc !== '2.0') return;
      const win = frame.contentWindow;
      if (!win) return;

      if (msg.method === 'ui/initialize' && msg.id !== undefined) {
        win.postMessage({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'ui-e2e-host', version: '1.0.0' },
            hostCapabilities: {
              serverTools: { listChanged: false },
              message: { text: {} },
            },
            hostContext: {
              theme: 'light',
              displayMode: 'inline',
              availableDisplayModes: ['inline'],
            },
          },
        }, '*');
        return;
      }

      if (msg.method === 'ui/notifications/initialized') {
        try {
          const openRes = await callHostTool('open_studio', ${initArgsJson});
          win.postMessage({
            jsonrpc: '2.0',
            method: 'ui/notifications/tool-result',
            params: openRes,
          }, '*');
          window.__hostReady = true;
        } catch (err) {
          console.error('open_studio bridge error:', err);
        }
        return;
      }

      if (msg.method === 'tools/call' && msg.id !== undefined) {
        try {
          const result = await callHostTool(msg.params.name, msg.params.arguments);
          win.postMessage({ jsonrpc: '2.0', id: msg.id, result }, '*');
        } catch (err) {
          win.postMessage({
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32000, message: err && err.message ? err.message : String(err) },
          }, '*');
        }
        return;
      }

      if (msg.method === 'ui/message' && msg.id !== undefined) {
        window.__sentMessages.push(msg.params);
        win.postMessage({ jsonrpc: '2.0', id: msg.id, result: { isError: false } }, '*');
        return;
      }

      if (msg.method === 'com.google.antigravity/toggle-aux-pane' && msg.id !== undefined) {
        window.__auxOpened.push(msg.params);
        win.postMessage({ jsonrpc: '2.0', id: msg.id, result: { isError: false } }, '*');
      }
    });
  </script>
</body>
</html>`;
}

export async function startStudioBrowserHarness({
  browserPath,
  serverPath,
  appHtmlPath,
  openStudioArgs = {},
}) {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bb-ui-e2e-'));
  const dataDir = path.join(tmpRoot, 'studio-data');
  const profileDir = path.join(tmpRoot, 'chrome-profile');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(profileDir, { recursive: true });

  // 1. 启动真实 MCP Server (dist/server.mjs)
  const mcpProc = spawn('node', [serverPath, `--data-dir=${dataDir}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let mcpBuf = '';
  let mcpSeq = 1;
  const mcpPending = new Map();

  const callMcpTool = (name, args) =>
    new Promise((resolve, reject) => {
      const id = ++mcpSeq;
      mcpPending.set(id, { resolve, reject });
      mcpProc.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args || {} } }) + '\n',
      );
    });

  await new Promise((resolve, reject) => {
    mcpProc.stdout.on('data', (chunk) => {
      mcpBuf += chunk.toString('utf8');
      const lines = mcpBuf.split('\n');
      mcpBuf = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.id === 1) {
          mcpProc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
          resolve();
        } else if (msg.id && mcpPending.has(msg.id)) {
          const { resolve: res, reject: rej } = mcpPending.get(msg.id);
          mcpPending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
          else if (msg.result?.isError) {
            const msgTxt = msg.result.content?.[0]?.text || JSON.stringify(msg.result);
            rej(new Error(msgTxt));
          } else res(msg.result);
        }
      }
    });
    mcpProc.on('error', reject);
    mcpProc.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'ui-e2e', version: '1.0' } },
      }) + '\n',
    );
  });

  // 2. 启动本地 HTTP 宿主网关，代理 app.html 与 /api/tool
  const appHtml = await fs.readFile(appHtmlPath, 'utf8');
  const hostHtml = buildHostPageHtml(openStudioArgs);
  const httpServer = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(hostHtml);
      return;
    }
    if (req.method === 'GET' && req.url === '/app.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(appHtml);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/tool') {
      let body = '';
      req.on('data', (c) => { body += c.toString('utf8'); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body || '{}');
          const toolRes = await callMcpTool(payload.name, payload.arguments);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(toolRes));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err instanceof Error ? err.message : String(err));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port: httpPort } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${httpPort}/`;

  // 3. 启动真实无头 Chromium 并连接原生 WebSocket CDP
  const chromeProc = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Browser launch timeout: ${stderr}`)), 15000);
    chromeProc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    chromeProc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const cdpPort = new URL(wsBrowserUrl).port;
  const targets = await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error('No Chromium page target available');
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let cdpSeq = 0;
  const cdpPending = new Map();
  const runtimeErrors = [];
  const consoleErrors = [];
  const eventWaiters = new Map();

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && cdpPending.has(msg.id)) {
      const { resolve, reject } = cdpPending.get(msg.id);
      cdpPending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'Uncaught exception';
        runtimeErrors.push(desc);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
      const list = eventWaiters.get(msg.method);
      if (list) {
        eventWaiters.delete(msg.method);
        for (const fn of list) fn(msg.params);
      }
    }
  });

  const cdpCall = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++cdpSeq;
      cdpPending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const waitEvent = (method, timeoutMs = 10000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting CDP event ${method}`)), timeoutMs);
      const arr = eventWaiters.get(method) || [];
      arr.push((p) => {
        clearTimeout(timer);
        resolve(p);
      });
      eventWaiters.set(method, arr);
    });

  await cdpCall('Page.enable');
  await cdpCall('Runtime.enable');
  await cdpCall('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 920,
    deviceScaleFactor: 1,
    mobile: false,
  });

  // 自动接管原生 confirm / alert，避免阻塞测试
  await cdpCall('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.confirm = () => true;
      window.alert = () => {};
    `,
  });

  const loadPromise = waitEvent('Page.loadEventFired', 15000);
  await cdpCall('Page.navigate', { url: baseUrl });
  await loadPromise;

  const evalHost = async (expr) => {
    const res = await cdpCall('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval failed');
    }
    return res.result?.value;
  };

  const evalInStudio = async (fnBody) => {
    const wrapped = `(() => {
      const f = document.getElementById('studioFrame');
      const doc = f && f.contentDocument;
      const win = f && f.contentWindow;
      if (!doc || !win) throw new Error('Studio iframe not mounted');
      return (${fnBody})(doc, win);
    })()`;
    return evalHost(wrapped);
  };

  const waitFor = async (predicateFn, timeoutMs = 10000, label = 'condition') => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await evalInStudio(predicateFn).catch(() => false);
      if (ok) return true;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Timeout (${timeoutMs}ms) waiting for ${label}`);
  };

  // 等待 iframe 与 MCP Apps 宿主完成握手且首次渲染完毕
  await (async () => {
    const start = Date.now();
    while (Date.now() - start < 10000) {
      const ready = await evalHost('Boolean(window.__hostReady)').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 60));
    }
  })();

  const click = async (selector) => {
    await waitFor(
      `(doc) => {
        const el = doc.querySelector(${JSON.stringify(selector)});
        if (!el || el.disabled) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }`,
      8000,
      `clickable ${selector}`,
    );
    await evalInStudio(`(doc) => {
      const el = doc.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.click();
    }`);
  };

  const fill = async (selector, value) => {
    await waitFor(`(doc) => Boolean(doc.querySelector(${JSON.stringify(selector)}))`, 8000, `input ${selector}`);
    await evalInStudio(`(doc) => {
      const el = doc.querySelector(${JSON.stringify(selector)});
      el.focus();
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
  };

  const select = async (selector, value) => {
    await waitFor(`(doc) => Boolean(doc.querySelector(${JSON.stringify(selector)}))`, 8000, `select ${selector}`);
    await evalInStudio(`(doc) => {
      const el = doc.querySelector(${JSON.stringify(selector)});
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
  };

  const close = async () => {
    try { ws.close(); } catch {}
    try { chromeProc.kill(); } catch {}
    try { httpServer.close(); } catch {}
    try { mcpProc.kill(); } catch {}
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  };

  return {
    tmpRoot,
    callMcpTool,
    evalHost,
    evalInStudio,
    waitFor,
    click,
    fill,
    select,
    getErrors: () => ({ runtimeErrors: [...runtimeErrors], consoleErrors: [...consoleErrors] }),
    close,
  };
}
