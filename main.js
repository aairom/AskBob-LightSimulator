'use strict';

// Load .env from the app's own directory (works regardless of CWD at launch)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

// node_modules/electron/index.js is patched to return the Electron built-in
// API when running inside Electron, so this plain require works correctly.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const { marked }         = require('marked');
const { markedHighlight } = require('marked-highlight');
const hljs               = require('highlight.js');
const os = require('os');

// ─── Configure marked with syntax highlighting (marked v5+ API) ───────────────
marked.use(markedHighlight({
  langPrefix: 'hljs language-',
  highlight(code, lang) {
    const language = hljs.getLanguage(lang) ? lang : 'plaintext';
    return hljs.highlight(code, { language }).value;
  },
}));
marked.use({ breaks: true, gfm: true });

// ─── Window reference ────────────────────────────────────────────────────────
let mainWindow = null;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Resolve the absolute path to the bob CLI at startup — without spawning
 * a login shell (which triggers Bob's MCP discovery and blocks for seconds).
 *
 * Strategy:
 *  1. Explicit BOB_CLI_PATH in .env → use directly if the file exists.
 *  2. Walk the well-known install locations for bob on macOS/Linux.
 *  3. Walk every directory already in process.env.PATH (Electron's PATH,
 *     which includes nvm dirs when launched from a terminal).
 *  4. Fall back to 'bob' and let the OS resolve it at spawn time.
 */
const BOB_CLI_PATH = (() => {
  // 1. Explicit override
  const explicit = process.env.BOB_CLI_PATH;
  if (explicit && explicit !== 'bob' && fs.existsSync(explicit)) return explicit;

  // 2. Well-known static locations (homebrew, nvm common versions, local bin)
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
        // alias may be "22.14" (partial) or "v22.14.0" (full) — find matching dir
        const nvmDir = `${home}/.nvm/versions/node`;
        const versions = fs.readdirSync(nvmDir);
        const match = versions.find(v => v === alias || v === `v${alias}` || v.startsWith(`v${alias}.`));
        return match ? [`${nvmDir}/${match}/bin/bob`] : [];
      } catch { return []; }
    })(),
    // scan a few recent nvm node versions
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

  // 3. Search process.env.PATH directories (already set by the terminal that
  //    launched Electron, includes nvm when opened from a shell)
  const envPath = process.env.PATH || '';
  for (const dir of envPath.split(':')) {
    const p = `${dir}/bob`;
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* skip */ }
  }

  // 4. Last resort — let spawn resolve it
  return 'bob';
})();

function getBobCLI() {
  return BOB_CLI_PATH;
}

/**
 * Returns the workspace directory Bob Shell will use.
 * Uses BOB_WORKSPACE_DIR env var, falls back to the user home directory.
 */
function getWorkspaceDir() {
  return process.env.BOB_WORKSPACE_DIR || os.homedir();
}

/**
 * Builds the conversation history string to inject as context.
 * @param {Array<{role: string, content: string}>} history
 * @returns {string}
 */
function buildContextPrompt(history, newMessage) {
  if (history.length === 0) {
    return newMessage;
  }

  const historyText = history
    .map(m => `${m.role === 'user' ? 'User' : 'Bob'}: ${m.content}`)
    .join('\n');

  return (
    `Below is the conversation so far. Continue naturally.\n\n` +
    `${historyText}\n\nUser: ${newMessage}`
  );
}

// ─── Bob Shell invocation ─────────────────────────────────────────────────────

/**
 * Calls Bob Shell in non-interactive mode, streaming stdout chunks back to the
 * renderer window via 'bob:chunk' events so the user sees output as it arrives
 * rather than waiting for the full process to close.
 *
 * @param {string} prompt    - Full prompt string including conversation history
 * @param {'ask'|'plan'} mode
 * @param {Electron.WebContents} sender - Renderer to stream chunks to
 * @returns {Promise<string>}           - Resolves with full accumulated text
 */
function invokeBob(prompt, mode, sender) {
  return new Promise((resolve, reject) => {
    const bobCLI = getBobCLI();
    const cwd    = getWorkspaceDir();

    const args = [
      `--chat-mode=${mode}`,
      '--hide-intermediary-output',
      '--auth-method', 'api-key',
      '-p', prompt,
    ];

    const env = {
      ...process.env,
      BOBSHELL_API_KEY: process.env.BOBSHELL_API_KEY || '',
    };

    const child = spawn(bobCLI, args, { cwd, env, shell: false });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', chunk => {
      const text = chunk.toString();
      stdout += text;
      // Stream each chunk to the renderer immediately
      if (sender && !sender.isDestroyed()) {
        sender.send('bob:chunk', text);
      }
    });

    child.stderr.on('data', chunk => { stderr += chunk.toString(); });

    child.on('close', code => {
      if (code !== 0 && stdout.trim() === '') {
        reject(new Error(stderr.trim() || `Bob Shell exited with code ${code}`));
      } else {
        resolve(stdout.trim());
      }
    });

    child.on('error', err => {
      if (err.code === 'ENOENT') {
        reject(new Error(
          `'${bobCLI}' not found. Make sure Bob Shell is installed and in your PATH, ` +
          `or set BOB_CLI_PATH in your .env file.`
        ));
      } else {
        reject(err);
      }
    });
  });
}

// ─── IPC handlers ─────────────────────────────────────────────────────────────

/**
 * Renderer → Main: send a chat message.
 * Payload: { message: string, mode: 'ask'|'plan', history: Array }
 *
 * Streams stdout chunks back via 'bob:chunk' IPC events so the UI can render
 * output progressively. The handle still resolves with the full response for
 * history accumulation and final Markdown rendering.
 */
ipcMain.handle('bob:send', async (event, { message, mode, history }) => {
  try {
    const prompt      = buildContextPrompt(history, message);
    const rawResponse = await invokeBob(prompt, mode, event.sender);
    // Render complete Markdown → HTML in main process (has full Node access)
    const renderedHtml = marked.parse(rawResponse || '_(no response)_');
    return { ok: true, response: rawResponse, html: renderedHtml };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * Renderer → Main: verify bob CLI is reachable.
 * Uses a fast synchronous which/where lookup — no child process spawned.
 */
ipcMain.handle('bob:ping', () => {
  // BOB_CLI_PATH resolved at startup — just stat the file, no process spawn
  const resolved = BOB_CLI_PATH;
  // 'bob' as fallback means full-path resolution failed; report not found so
  // the user sees a clear message rather than a silent hang.
  const ok = resolved !== 'bob' && fs.existsSync(resolved);
  return { ok, version: resolved };
});

/**
 * Renderer → Main: open external URL in default browser.
 */
ipcMain.on('open-external', (_event, url) => {
  shell.openExternal(url);
});

// ─── Window creation ──────────────────────────────────────────────────────────

function createWindow() {
  // Pick the right icon format per platform
  const iconPath = process.platform === 'win32'
    ? path.join(__dirname, 'assets', 'icon.ico')
    : path.join(__dirname, 'assets', 'icon.icns');

  mainWindow = new BrowserWindow({
    width: 1024,
    height: 768,
    minWidth: 640,
    minHeight: 480,
    title: 'AskBob-LightSimulator',
    icon: iconPath,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,  // renderer cannot access Node — security boundary
      nodeIntegration: false,  // Node disabled in renderer
      // sandbox: false (default) — preload needs require() for contextBridge/ipcRenderer
    },
    show: false, // shown after ready-to-show to avoid flash
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── App lifecycle ────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    // macOS: re-create window when dock icon is clicked and no windows are open
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // On macOS apps stay active until the user quits explicitly
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
