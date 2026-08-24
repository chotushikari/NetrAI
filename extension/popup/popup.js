// popup.js — Popup UI logic

let currentTabId = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab.id;

  // Check if agent already running
  chrome.runtime.sendMessage({ type: 'GET_STATE', tabId: currentTabId }, (state) => {
    if (state?.running) setRunningUI(true);
  });

  document.getElementById('start-btn').addEventListener('click', startAgent);
  document.getElementById('stop-btn').addEventListener('click', stopAgent);
  document.getElementById('ask-submit').addEventListener('click', submitAnswer);
});

// ─── Listen for updates from background ──────────────────────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.tabId !== currentTabId) return;

  switch (msg.type) {
    case 'STATUS':
      updateStatus(msg.message);
      break;
    case 'ACTION':
      logAction(msg.action);
      break;
    case 'PREVIEW':
      showPreview(msg.raw, msg.sanitized);
      break;
    case 'ASK_USER':
      showAskUser(msg.question);
      break;
    case 'ERROR':
      updateStatus(`Error: ${msg.message}`, true);
      setRunningUI(false);
      break;
  }
});

// ─── Start agent ──────────────────────────────────────────────────────────────
function startAgent() {
  const task = document.getElementById('task-input').value.trim();
  if (!task) return;

  setRunningUI(true);
  clearLog();
  show('status-section');
  hide('ask-section');

  chrome.runtime.sendMessage({ type: 'START_AGENT', tabId: currentTabId, task });
}

// ─── Stop agent ───────────────────────────────────────────────────────────────
function stopAgent() {
  chrome.runtime.sendMessage({ type: 'STOP_AGENT', tabId: currentTabId });
  setRunningUI(false);
  updateStatus('Agent stopped by user.');
}

// ─── UI helpers ───────────────────────────────────────────────────────────────
function setRunningUI(running) {
  document.getElementById('start-btn').disabled = running;
  document.getElementById('stop-btn').disabled = !running;
  document.getElementById('task-input').disabled = running;
  document.getElementById('spinner').classList.toggle('hidden', !running);
}

function updateStatus(message, isError = false) {
  const el = document.getElementById('status-text');
  el.textContent = message;
  el.style.color = isError ? '#fc8181' : '#a0aec0';
}

function logAction(action) {
  const log = document.getElementById('action-log');
  const line = document.createElement('div');
  line.textContent = `→ ${action.type}${action.selector ? ' ' + action.selector : ''}${action.value ? ' = "' + action.value + '"' : ''}`;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;

  if (action.type === 'done') {
    setRunningUI(false);
    updateStatus('Task completed!');
  }
}

function showPreview(rawDataUrl, sanitizedDataUrl) {
  show('preview-section');
  document.getElementById('raw-preview').src = rawDataUrl;
  document.getElementById('sanitized-preview').src = sanitizedDataUrl;
}

function showAskUser(question) {
  show('ask-section');
  setRunningUI(false);
  document.getElementById('ask-question').textContent = `Agent needs input: ${question}`;
}

function submitAnswer() {
  const answer = document.getElementById('ask-input').value.trim();
  if (!answer) return;
  hide('ask-section');
  // Resume agent with user's answer
  chrome.runtime.sendMessage({ type: 'USER_ANSWER', tabId: currentTabId, answer });
}

function clearLog() {
  document.getElementById('action-log').innerHTML = '';
}

function show(id) { document.getElementById(id).style.display = 'block'; }
function hide(id) { document.getElementById(id).style.display = 'none'; }
