'use strict';

// Load .env from the app's own directory
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const http    = require('http');
const fs      = require('fs');
const os      = require('os');
const { spawn } = require('child_process');
const { marked }          = require('marked');
const { markedHighlight } = require('marked-highlight');
const hljs                = require('highlight.js');

// ─── Configure marked ─────────────────────────────────────────────────────────
marked.use(markedHighlight({
  langPrefix: 'hljs language-',
  highlight(code, lang) {
    const language = hljs.getLanguage(lang) ? lang : 'plaintext';
    return hljs.highlight(code, { language }).value;
  },
}));
marked.use({ breaks: true, gfm: true });

// ─── Resolve bob CLI path ─────────────────────────────────────────────────────
const BOB_CLI_PATH = (() => {
  const explicit = process.env.BOB_CLI_PATH;
  if (explicit && explicit !== 'bob' && fs.existsSync(explicit)) return explicit;

  const home = os.homedir();
  const candidates = [
    '/opt/homebrew/bin/bob',
    '/usr/local/bin/bob',
    `${home}/.local/bin/bob`,
    `${home}/.nvm/versions/node/current/bin/bob`,
    // Resolve nvm default alias (e.g. ~/.nvm/alias/default → "22.14")
    ...(() => {
      try {
        const alias = fs.readFileSync(`${home}/.nvm/alias/default`, 'utf8').trim();
        const nvmDir = `${home}/.nvm/versions/node`;
        const versions = fs.readdirSync(nvmDir);
        const match = versions.find(v => v === alias || v === `v${alias}` || v.startsWith(`v${alias}.`));
        return match ? [`${nvmDir}/${match}/bin/bob`] : [];
      } catch { return []; }
    })(),
    // Scan recent nvm versions
    ...(() => {
      const nvmDir = `${home}/.nvm/versions/node`;
      try {
        return fs.readdirSync(nvmDir)
          .sort().reverse().slice(0, 6)
          .map(v => `${nvmDir}/${v}/bin/bob`);
      } catch { return []; }
    })(),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  // Search PATH directories
  const envPath = process.env.PATH || '';
  for (const dir of envPath.split(':')) {
    const p = `${dir}/bob`;
    try { if (fs.existsSync(p)) return p; } catch { /* skip */ }
  }

  return 'bob'; // last resort
})();

const PORT = parseInt(process.env.PORT || '3747', 10);
const HOST = process.env.HOST || '0.0.0.0';

// ─── Runtime-mutable workspace ───────────────────────────────────────────────
// Starts from .env / default, but can be changed live via POST /api/workspace
let activeWorkspace = process.env.BOB_WORKSPACE_DIR || __dirname;
const RENDERER_DIR = path.join(__dirname, 'renderer');
const ASSETS_DIR   = path.join(__dirname, 'assets');
const HLJS_CSS     = path.join(__dirname, 'node_modules', 'highlight.js', 'styles', 'github.css');

// ─── MIME types ───────────────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
  '.icns': 'image/png',
};

// ─── Build conversation prompt ────────────────────────────────────────────────
function buildContextPrompt(history, newMessage) {
  if (!history || history.length === 0) return newMessage;
  const historyText = history
    .map(m => `${m.role === 'user' ? 'User' : 'Bob'}: ${m.content}`)
    .join('\n');
  return `Below is the conversation so far. Continue naturally.\n\n${historyText}\n\nUser: ${newMessage}`;
}

// ─── Static file helper ───────────────────────────────────────────────────────
function serveFile(res, filePath) {
  const ext  = path.extname(filePath);
  const mime = MIME[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
}

// ─── HTTP server ──────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];

  // ── GET /api/ping ─────────────────────────────────────────────────────────
  if (req.method === 'GET' && url === '/api/ping') {
    const ok = BOB_CLI_PATH !== 'bob' && fs.existsSync(BOB_CLI_PATH);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok, version: BOB_CLI_PATH, workspace: activeWorkspace }));
    return;
  }

  // ── GET /api/help ─────────────────────────────────────────────────────────
  if (req.method === 'GET' && url === '/api/help') {
    const shellCmd = `unset ELECTRON_RUN_AS_NODE; ${BOB_CLI_PATH} --help`;
    const child = spawn('/bin/zsh', ['-c', shellCmd], {
      env: {
        HOME: os.homedir(),
        TERM: 'dumb',
        PATH: process.env.PATH || '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
      },
      shell: false,
    });
    let out = '';
    child.stdout.on('data', d => { out += d.toString(); });
    child.stderr.on('data', d => { out += d.toString(); });
    child.on('close', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ help: out }));
    });
    return;
  }

  // ── POST /api/workspace ───────────────────────────────────────────────────
  if (req.method === 'POST' && url === '/api/workspace') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let payload;
      try { payload = JSON.parse(body); } catch { res.writeHead(400); res.end('Bad JSON'); return; }
      const dir = (payload.workspace || '').trim();
      if (!dir) { res.writeHead(400); res.end('Missing workspace field'); return; }
      if (!fs.existsSync(dir)) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Directory not found: ${dir}` }));
        return;
      }
      activeWorkspace = dir;
      console.log(`  📂  Workspace changed to: ${activeWorkspace}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, workspace: activeWorkspace }));
    });
    return;
  }

  // ── POST /api/chat  (SSE streaming) ──────────────────────────────────────
  if (req.method === 'POST' && url === '/api/chat') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let payload;
      try { payload = JSON.parse(body); }
      catch { res.writeHead(400); res.end('Bad JSON'); return; }

      const { message, mode, history } = payload;

      const prompt = buildContextPrompt(history, message);

      // ask  → bob answers/explains questions
      // plan → bob uses 'code' mode which actually writes files
      const chatMode = mode === 'plan' ? 'code' : 'ask';
      const args = [
        `--chat-mode=${chatMode}`,
        '--hide-intermediary-output',
        '--auth-method', 'api-key',
        '--allowed-mcp-server-names', '__none__',
        '-p', prompt,
      ];

      // Build a clean env for bob — must NOT inherit ELECTRON_RUN_AS_NODE
      // (set to "1" by Bob IDE), which causes bob to run as plain Node and
      // dump its own bundle source instead of executing as a CLI tool.
      const env = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
      }
      env.BOBSHELL_API_KEY = process.env.BOBSHELL_API_KEY || '';

      // ── SSE headers ────────────────────────────────────────────────────────
      res.writeHead(200, {
        'Content-Type':  'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection':    'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const send = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      // Safe write — ignores writes after client disconnects.
      // Use res 'close' not req 'close': req fires on body-end too,
      // which would prematurely mark the client as gone.
      let clientGone = false;
      res.on('close', () => { clientGone = true; });
      const safeSend = (event, data) => { if (!clientGone) send(event, data); };
      const safeEnd  = ()            => { if (!clientGone) res.end(); };

      const cwd = activeWorkspace;
      // Launch bob via a login shell with a minimal clean environment.
      // ELECTRON_RUN_AS_NODE=1 (set by Bob IDE) causes bob to dump its own
      // bundle instead of running as a CLI — a login shell with explicit
      // `unset` is the only reliable way to strip it.
      const shellCmd = `unset ELECTRON_RUN_AS_NODE; ${BOB_CLI_PATH} ${args.map(a => JSON.stringify(a)).join(' ')}`;
      const child = spawn('/bin/zsh', ['-c', shellCmd], {
        cwd,
        env: {
          HOME:             os.homedir(),
          TERM:             'xterm',
          PATH:             process.env.PATH || '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
          BOBSHELL_API_KEY: env.BOBSHELL_API_KEY,
        },
        shell: false,
      });

      let fullText = '';

      child.stdout.on('data', chunk => {
        const text = chunk.toString();
        fullText += text;
        if (!clientGone) send('chunk', { text });
      });

      child.stderr.on('data', () => { /* suppress MCP noise */ });

      child.on('close', (code, signal) => {
        if (signal) {
          // killed by signal — treat as error only if nothing was received
          if (fullText.trim() === '') safeSend('error', { message: `Bob Shell was terminated (${signal})` });
          else { const html = marked.parse(fullText.trim()); safeSend('done', { text: fullText.trim(), html }); }
        } else if (code !== 0 && fullText.trim() === '') {
          safeSend('error', { message: `Bob Shell exited with code ${code}` });
        } else {
          const html = marked.parse(fullText.trim() || '_(no response)_');
          safeSend('done', { text: fullText.trim(), html });
        }
        safeEnd();
      });

      child.on('error', err => {
        if (err.code === 'ENOENT') {
          safeSend('error', { message: `'${BOB_CLI_PATH}' not found. Make sure Bob Shell is installed and in your PATH, or set BOB_CLI_PATH in your .env file.` });
        } else {
          safeSend('error', { message: err.message });
        }
        safeEnd();
      });
    });
    return;
  }

  // ── Static assets ─────────────────────────────────────────────────────────

  // highlight.js CSS
  if (url === '/hljs/github.css') {
    serveFile(res, HLJS_CSS);
    return;
  }

  // Assets (icon etc.)
  if (url.startsWith('/assets/')) {
    serveFile(res, path.join(ASSETS_DIR, url.slice('/assets/'.length)));
    return;
  }

  // Renderer files (index.html, app.js, style.css)
  const rendererFile = url === '/' ? 'index.html' : url.slice(1);
  const rendererPath = path.join(RENDERER_DIR, rendererFile);
  // Safety: must stay inside renderer dir
  if (!rendererPath.startsWith(RENDERER_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  serveFile(res, rendererPath);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  ❌  Port ${PORT} is already in use.`);
    console.error(`     Kill the existing process:  lsof -ti tcp:${PORT} | xargs kill -9`);
    console.error(`     Or stop AskBob-LightSimulator first: ./scripts/stop.sh\n`);
  } else {
    console.error(`\n  ❌  Server error: ${err.message}\n`);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║   AskBob-LightSimulator — IBM Bob App    ║');
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
  console.log(`  ✅  Server running at: http://127.0.0.1:${PORT}`);
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
    console.log(`  📱  Simulator/device access: http://<your-mac-ip>:${PORT}`);
  }
  console.log(`  🤖  Bob CLI:           ${BOB_CLI_PATH}`);
  console.log(`  📂  Workspace:         ${process.env.BOB_WORKSPACE_DIR || __dirname}`);
  console.log('');
  console.log('  Open the URL above in your browser to start chatting.');
  console.log('  Press Ctrl+C to stop.');
  console.log('');
});
