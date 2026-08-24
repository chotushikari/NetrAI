// background.js — Service Worker (no ES module imports)

const SERVER_URL = 'http://localhost:8000';
const agentState = {};

// ─── Messages from popup / content ───────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'START_AGENT') {
    startAgent(msg.tabId, msg.task);
    sendResponse({ status: 'started' });
  }
  if (msg.type === 'STOP_AGENT') {
    stopAgent(msg.tabId);
    sendResponse({ status: 'stopped' });
  }
  if (msg.type === 'GET_STATE') {
    sendResponse(agentState[msg.tabId] || { running: false });
  }
  if (msg.type === 'CONTENT_READY') {
    // content script loaded in tab
  }
  return true;
});

// ─── Start ────────────────────────────────────────────────────────────────────
async function startAgent(tabId, task) {
  agentState[tabId] = { running: true, task, history: [], step: 0 };
  notifyPopup(tabId, { type: 'STATUS', message: 'Agent started...' });
  runLoop(tabId);
}

function stopAgent(tabId) {
  if (agentState[tabId]) agentState[tabId].running = false;
  notifyPopup(tabId, { type: 'STATUS', message: 'Agent stopped.' });
}

// ─── Main loop ────────────────────────────────────────────────────────────────
async function runLoop(tabId) {
  const state = agentState[tabId];

  while (state && state.running) {
    try {
      state.step++;
      notifyPopup(tabId, { type: 'STATUS', message: `Step ${state.step}: Capturing screen...` });

      // 1. Capture screenshot
      const rawDataUrl = await captureTab();

      // 2. Sanitize via content script
      notifyPopup(tabId, { type: 'STATUS', message: `Step ${state.step}: Sanitizing...` });
      const sanitized = await sanitizeInTab(tabId, rawDataUrl);

      // 3. Send preview to popup
      notifyPopup(tabId, { type: 'PREVIEW', raw: rawDataUrl, sanitized: 'data:image/jpeg;base64,' + sanitized.sanitizedBase64 });

      // 4. Ask server/LLM
      notifyPopup(tabId, { type: 'STATUS', message: `Step ${state.step}: Asking AI...` });
      const action = await askServer(sanitized.sanitizedBase64, sanitized.redactionManifest, state.task, state.history);

      notifyPopup(tabId, { type: 'ACTION', action });

      // 5. Check terminal conditions
      if (action.type === 'done') {
        state.running = false;
        notifyPopup(tabId, { type: 'STATUS', message: 'Task completed!' });
        break;
      }
      if (action.type === 'ask_user') {
        state.running = false;
        notifyPopup(tabId, { type: 'ASK_USER', question: action.question });
        break;
      }

      // 6. Execute action
      notifyPopup(tabId, { type: 'STATUS', message: `Step ${state.step}: Executing ${action.type}...` });
      await executeAction(tabId, action);
      state.history.push(action);

      await sleep(1500);

    } catch (err) {
      console.error('[Agent]', err);
      notifyPopup(tabId, { type: 'ERROR', message: err.message });
      state.running = false;
      break;
    }
  }
}

// ─── Tab capture ──────────────────────────────────────────────────────────────
function captureTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(null, { format: 'png' }, (dataUrl) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(dataUrl);
    });
  });
}

// ─── Sanitize via content script ──────────────────────────────────────────────
function sanitizeInTab(tabId, rawDataUrl) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { type: 'SANITIZE', rawDataUrl }, (response) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else if (!response) reject(new Error('No response from content script'));
      else if (response.error) reject(new Error(response.error));
      else resolve(response);
    });
  });
}

// ─── Execute action ───────────────────────────────────────────────────────────
async function executeAction(tabId, action) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (action) => {
      const el = action.selector ? document.querySelector(action.selector) : null;
      if (action.type === 'click' && el) { el.click(); return; }
      if (action.type === 'type' && el) {
        el.focus(); el.value = action.value || '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      if (action.type === 'scroll') { window.scrollBy({ top: action.amount || 300, behavior: 'smooth' }); return; }
      if (action.type === 'navigate') { window.location.href = action.url; return; }
    },
    args: [action]
  });
}

// ─── Server call ──────────────────────────────────────────────────────────────
async function askServer(sanitizedBase64, redactionManifest, task, history) {
  const res = await fetch(`${SERVER_URL}/agent/tick`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: sanitizedBase64, redaction_manifest: redactionManifest, task, history })
  });
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function notifyPopup(tabId, data) {
  chrome.runtime.sendMessage({ ...data, tabId }).catch(() => {});
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}
