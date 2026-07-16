'use strict';

/**
 * AskBob-LightSimulator renderer — chat UI logic.
 * Communicates with the local Node.js server via fetch (ping) and
 * Server-Sent Events (streaming chat responses).
 */

// ─── State ────────────────────────────────────────────────────────────────────

/** @type {'ask'|'plan'} */
let currentMode = 'ask';
let workspace = '';

/**
 * Conversation history injected into every new prompt so Bob (stateless) has context.
 * @type {Array<{role:'user'|'bob', content:string}>}
 */
let conversationHistory = [];

/** True while waiting for a Bob response */
let isBusy = false;

/** AbortController for the active fetch, so Clear can cancel it */
let activeAbort = null;

// ─── DOM references ───────────────────────────────────────────────────────────

const chatArea  = document.getElementById('chat-area');
const welcome   = document.getElementById('welcome');
const userInput = document.getElementById('user-input');
const sendBtn   = document.getElementById('send-btn');
const clearBtn  = document.getElementById('clear-btn');
const statusDot   = document.getElementById('status-indicator');
const statusText  = document.getElementById('status-text');
const cancelBtn   = document.getElementById('cancel-btn');
const downloadBtn = document.getElementById('download-btn');
const modeHint  = document.getElementById('mode-hint');
const btnAsk    = document.getElementById('btn-ask');
const btnPlan   = document.getElementById('btn-plan');

// Workspace picker
const workspaceBtn     = document.getElementById('workspace-btn');
const workspaceLabel   = document.getElementById('workspace-label');
const workspacePopover = document.getElementById('workspace-popover');
const workspaceInput   = document.getElementById('workspace-input');
const workspaceApply   = document.getElementById('workspace-apply');
const workspaceError   = document.getElementById('workspace-error');

// Help modal
const helpBtn          = document.getElementById('help-btn');
const helpModal        = document.getElementById('help-modal');
const helpModalContent = document.getElementById('help-modal-content');
const helpModalClose   = document.getElementById('help-modal-close');
const helpModalVersion = document.getElementById('help-modal-version');

// ─── Status bar ───────────────────────────────────────────────────────────────

function setStatus(state, message) {
  statusDot.className = state;
  statusText.textContent = message;
}

// ─── Mode switching ───────────────────────────────────────────────────────────

function switchMode(mode) {
  currentMode = mode;
  btnAsk.classList.toggle('active', mode === 'ask');
  btnPlan.classList.toggle('active', mode === 'plan');
  if (mode === 'ask') {
    modeHint.innerHTML = 'Mode: <strong>Ask</strong> — get answers, explanations, and insights';
  } else {
    const ws = workspace ? ` · writes to <code title="${workspace}">${workspace.split('/').pop()}</code>` : '';
    modeHint.innerHTML = `Mode: <strong>Plan</strong> — creates &amp; edits files${ws}`;
  }
  userInput.placeholder = mode === 'ask'
    ? 'Ask Bob a question… (Enter to send, Shift+Enter for new line)'
    : 'Describe what to build or write… (Enter to send, Shift+Enter for new line)';
}

btnAsk.addEventListener('click',  () => switchMode('ask'));
btnPlan.addEventListener('click', () => switchMode('plan'));

// ─── Message rendering ────────────────────────────────────────────────────────

function appendMessage(role, content, mode) {
  if (welcome) welcome.style.display = 'none';

  const wrapper = document.createElement('div');
  wrapper.className = `message ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');

  if (role === 'bob') {
    const img = document.createElement('img');
    img.src = '/assets/icon.png';
    img.alt = 'Bob';
    img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover;';
    avatar.appendChild(img);
  } else {
    avatar.textContent = 'You';
  }

  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (role === 'bob' && mode) {
    const badge = document.createElement('span');
    badge.className = `mode-badge ${mode}`;
    badge.textContent = mode;
    bubble.appendChild(badge);
    bubble.appendChild(document.createElement('br'));
  }

  if (role === 'user') {
    const p = document.createElement('p');
    p.textContent = content;
    bubble.appendChild(p);
  } else {
    const mdDiv = document.createElement('div');
    mdDiv.innerHTML = content;
    bubble.appendChild(mdDiv);
  }

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);
  chatArea.appendChild(wrapper);
  scrollToBottom();
  return bubble;
}

function appendTypingIndicator() {
  if (welcome) welcome.style.display = 'none';
  const wrapper = document.createElement('div');
  wrapper.className = 'message bob';
  wrapper.id = 'typing-indicator';

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = 'B';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);
  chatArea.appendChild(wrapper);
  scrollToBottom();
  return wrapper;
}

function removeTypingIndicator() {
  const el = document.getElementById('typing-indicator');
  if (el) el.remove();
}

function scrollToBottom() {
  chatArea.scrollTop = chatArea.scrollHeight;
}

// ─── Send message ─────────────────────────────────────────────────────────────

async function sendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed || isBusy) return;

  isBusy = true;
  sendBtn.disabled  = true;
  cancelBtn.style.display = 'inline-block';
  userInput.value  = '';
  autoResizeTextarea();

  appendMessage('user', trimmed);
  const typingWrapper = appendTypingIndicator();

  // Live elapsed timer so the user knows the request is in-flight
  let elapsed = 0;
  setStatus('busy', 'Bob is thinking… (0s)');
  const timer = setInterval(() => {
    elapsed++;
    setStatus('busy', `Bob is thinking… (${elapsed}s)`);
  }, 1000);

  // Streaming bubble — created on first chunk
  let streamBubble  = null;
  let streamContent = null;
  let accumulated   = '';

  const abort = new AbortController();
  activeAbort = abort;

  const stopTimer = () => clearInterval(timer);

  try {
    const response = await fetch('/api/chat', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ message: trimmed, mode: currentMode, history: conversationHistory }),
      signal:  abort.signal,
    });

    if (!response.ok) {
      throw new Error(`Server error: ${response.status}`);
    }

    const reader  = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Parse SSE lines from buffer
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete last line

      let event = 'message';
      for (const line of lines) {
        if (line.startsWith('event: ')) {
          event = line.slice(7).trim();
        } else if (line.startsWith('data: ')) {
          const data = JSON.parse(line.slice(6));

          if (event === 'chunk') {
            accumulated += data.text;

            if (!streamBubble) {
              typingWrapper.remove();
              if (welcome) welcome.style.display = 'none';

              const wrapper = document.createElement('div');
              wrapper.className = 'message bob';

              const avatar = document.createElement('div');
              avatar.className = 'avatar';
              avatar.setAttribute('aria-hidden', 'true');
              const img = document.createElement('img');
              img.src = '/assets/icon.png';
              img.alt = 'Bob';
              img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover;';
              avatar.appendChild(img);

              streamBubble = document.createElement('div');
              streamBubble.className = 'bubble';

              const badge = document.createElement('span');
              badge.className = `mode-badge ${currentMode}`;
              badge.textContent = currentMode;
              streamBubble.appendChild(badge);
              streamBubble.appendChild(document.createElement('br'));

              streamContent = document.createElement('pre');
              streamContent.className = 'stream-text';
              streamBubble.appendChild(streamContent);

              wrapper.appendChild(avatar);
              wrapper.appendChild(streamBubble);
              chatArea.appendChild(wrapper);
            }

            streamContent.textContent = accumulated;
            scrollToBottom();

          } else if (event === 'done') {
            stopTimer();
            removeTypingIndicator();
            const { text: rawText, html: renderedHtml } = data;

            if (streamBubble) {
              streamContent.remove();
              const mdDiv = document.createElement('div');
              mdDiv.innerHTML = renderedHtml;
              streamBubble.appendChild(mdDiv);
            } else {
              appendMessage('bob', renderedHtml, currentMode);
            }

            conversationHistory.push({ role: 'user', content: trimmed });
            conversationHistory.push({ role: 'bob',  content: rawText });
            setStatus('ok', `Bob responded · ${currentMode} mode`);
            downloadBtn.disabled = false;

          } else if (event === 'error') {
            stopTimer();
            removeTypingIndicator();
            if (streamBubble) streamBubble.closest('.message').remove();
            appendMessage('error', `<p>⚠️ <strong>Error:</strong> ${data.message}</p>`);
            setStatus('error', 'Bob returned an error');
          }

          event = 'message'; // reset after each data line
        }
      }
    }

  } catch (err) {
    stopTimer();
    if (err.name !== 'AbortError') {
      removeTypingIndicator();
      if (streamBubble) streamBubble.closest('.message')?.remove();
      appendMessage('error', `<p>⚠️ <strong>Unexpected error:</strong> ${err.message}</p>`);
      setStatus('error', 'Something went wrong');
    }
  } finally {
    stopTimer();
    isBusy = false;
    activeAbort = null;
    sendBtn.disabled        = false;
    cancelBtn.style.display = 'none';
    userInput.focus();
    scrollToBottom();
  }
}

// ─── Input handling ───────────────────────────────────────────────────────────

function autoResizeTextarea() {
  userInput.style.height = 'auto';
  userInput.style.height = Math.min(userInput.scrollHeight, 140) + 'px';
}

userInput.addEventListener('input', autoResizeTextarea);

userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage(userInput.value);
  }
});

sendBtn.addEventListener('click', () => sendMessage(userInput.value));

// ─── Clear conversation ───────────────────────────────────────────────────────

cancelBtn.addEventListener('click', () => {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  cancelBtn.style.display = 'none';
  removeTypingIndicator();
  setStatus('ok', 'Request cancelled · Bob Shell ready');
});

// ─── Download conversation ────────────────────────────────────────────────────

downloadBtn.addEventListener('click', () => {
  if (conversationHistory.length === 0) return;

  const now = new Date();
  const ts  = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `askbob-lightsimulator-${ts}.md`;

  const lines = [`# AskBob-LightSimulator Conversation\n_Exported: ${now.toLocaleString()}_\n`];
  for (const msg of conversationHistory) {
    if (msg.role === 'user') {
      lines.push(`## You\n${msg.content}\n`);
    } else {
      lines.push(`## Bob\n${msg.content}\n`);
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
});

clearBtn.addEventListener('click', () => {
  if (activeAbort) { activeAbort.abort(); activeAbort = null; }
  isBusy = false;
  sendBtn.disabled = false;
  cancelBtn.style.display = 'none';
  downloadBtn.disabled    = true;
  conversationHistory = [];

  chatArea.querySelectorAll('.message').forEach(m => m.remove());
  removeTypingIndicator();
  if (welcome) welcome.style.display = 'flex';

  setStatus('ok', 'Conversation cleared · Bob Shell ready');
  userInput.focus();
});

// ─── Suggestion chips ─────────────────────────────────────────────────────────

document.getElementById('suggestion-chips').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (chip && chip.dataset.prompt) {
    userInput.value = chip.dataset.prompt;
    autoResizeTextarea();
    userInput.focus();
  }
});

// ─── Bob Shell health check ───────────────────────────────────────────────────

async function checkBobShell() {
  setStatus('', 'Checking Bob Shell…');
  try {
    const res  = await fetch('/api/ping');
    const data = await res.json();
    const { ok, version } = data;
    workspace = data.workspace || '';
    if (ok) {
      const label = version ? ` · ${version.split('/').pop()}` : '';
      setStatus('ok', `Bob Shell detected${label} — ready · workspace: ${workspace}`);
      workspaceLabel.textContent = workspace.split('/').pop() || workspace;
      switchMode(currentMode); // refresh hint with workspace path
    } else {
      setStatus('error', 'Bob Shell not found — install it or set BOB_CLI_PATH in your .env file');
      appendMessage('error',
        `<p>⚠️ <strong>Bob Shell not detected.</strong></p>` +
        `<p>Make sure Bob Shell is installed and <code>bob</code> is in your PATH.</p>` +
        `<p>Then set your <code>BOBSHELL_API_KEY</code> in the <code>.env</code> file.</p>`
      );
    }
  } catch {
    setStatus('error', 'Cannot reach server — is it running?');
  }
}

// ─── Workspace picker ─────────────────────────────────────────────────────────

// Toggle popover open/close on button click
workspaceBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isHidden = workspacePopover.hidden;
  workspacePopover.hidden = !isHidden;
  if (!workspacePopover.hidden) {
    workspaceInput.value = workspace;
    workspaceError.textContent = '';
    workspaceInput.focus();
    workspaceInput.select();
  }
});

// Close popover when clicking outside
document.addEventListener('click', (e) => {
  if (!workspacePopover.hidden && !workspacePopover.contains(e.target) && e.target !== workspaceBtn) {
    workspacePopover.hidden = true;
  }
});

// Enter key in input triggers Apply
workspaceInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') applyWorkspace();
  if (e.key === 'Escape') workspacePopover.hidden = true;
});

workspaceApply.addEventListener('click', applyWorkspace);

async function applyWorkspace() {
  const dir = workspaceInput.value.trim();
  if (!dir) { workspaceError.textContent = 'Path cannot be empty.'; return; }

  workspaceApply.disabled = true;
  workspaceError.textContent = '';

  try {
    const res = await fetch('/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace: dir }),
    });

    if (res.ok) {
      const data = await res.json();
      workspace = data.workspace || dir;
      workspaceLabel.textContent = workspace.split('/').pop() || workspace;
      switchMode(currentMode); // refresh plan-mode hint with new workspace
      workspacePopover.hidden = true;
      setStatus('ok', `Workspace changed · ${workspace}`);
    } else {
      const data = await res.json().catch(() => ({}));
      workspaceError.textContent = data.error || `Error ${res.status}`;
    }
  } catch (err) {
    workspaceError.textContent = `Network error: ${err.message}`;
  } finally {
    workspaceApply.disabled = false;
  }
}

// ─── Help modal ───────────────────────────────────────────────────────────────

let helpLoaded = false;

helpBtn.addEventListener('click', async () => {
  helpModal.hidden = false;
  if (helpLoaded) return;

  helpModalContent.textContent = 'Loading…';
  try {
    const res  = await fetch('/api/help');
    const data = await res.json();
    helpModalContent.textContent = data.help || '(no output)';
    // Show bob version in footer — grab first line that contains "version"
    const verLine = (data.help || '').split('\n').find(l => /version/i.test(l));
    if (verLine) helpModalVersion.textContent = verLine.trim();
    helpLoaded = true;
  } catch (err) {
    helpModalContent.textContent = `Error loading help: ${err.message}`;
  }
});

helpModalClose.addEventListener('click', () => { helpModal.hidden = true; });

// Close on backdrop click
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) helpModal.hidden = true;
});

// Close on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !helpModal.hidden) helpModal.hidden = true;
});

// ─── Init ─────────────────────────────────────────────────────────────────────

(function init() {
  switchMode('ask');
  userInput.focus();
  checkBobShell();
})();
