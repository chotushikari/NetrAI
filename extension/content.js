// content.js — injected into every page

// ─── PII patterns ────────────────────────────────────────────────────────────
const PII_FIELD_PATTERN = /name|email|phone|mobile|dob|birth|address|aadhaar|aadhar|pan\b|ssn|passport|card|cvv|otp|password|pincode|zip|gender|age|salary/i;

const PII_REGEX = [
  { type: 'aadhaar',     re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
  { type: 'pan',         re: /\b[A-Z]{5}\d{4}[A-Z]\b/ },
  { type: 'phone',       re: /\b[6-9]\d{9}\b/ },
  { type: 'email',       re: /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i },
  { type: 'credit_card', re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
];

// ─── DOM sensitive region detection ─────────────────────────────────────────
function getDOMSensitiveRegions() {
  const regions = [];

  // Password fields
  document.querySelectorAll('input[type="password"]').forEach(el => {
    const box = el.getBoundingClientRect();
    if (box.width > 0) regions.push({ box: rectToObj(box), type: 'password' });
  });

  // PII-labelled inputs with values
  document.querySelectorAll('input:not([type="password"]):not([type="submit"]):not([type="button"]), textarea').forEach(el => {
    if (!el.value) return;
    const label = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('autocomplete')]
      .filter(Boolean).join(' ');
    if (PII_FIELD_PATTERN.test(label)) {
      const box = el.getBoundingClientRect();
      if (box.width > 0) regions.push({ box: rectToObj(box), type: 'pii_input' });
    }
  });

  // Sensitive visible text (Aadhaar, PAN, phone etc)
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue || '';
    for (const { type, re } of PII_REGEX) {
      if (re.test(text)) {
        const range = document.createRange();
        range.selectNode(walker.currentNode);
        const box = range.getBoundingClientRect();
        if (box.width > 0) regions.push({ box: rectToObj(box), type });
        break;
      }
    }
  }

  return regions;
}

// ─── Sanitize screenshot ──────────────────────────────────────────────────────
function sanitizeScreenshot(rawDataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);

      const regions = getDOMSensitiveRegions();
      const manifest = [];

      regions.forEach((region, idx) => {
        const { x, y, width, height } = region.box;
        const sx = x + window.scrollX;
        const sy = y + window.scrollY;

        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(sx, sy, width, height);
        ctx.fillStyle = '#e74c3c';
        ctx.font = `bold ${Math.min(12, height * 0.6)}px monospace`;
        ctx.fillText(`[${region.type.toUpperCase()}]`, sx + 4, sy + height * 0.7);

        manifest.push({ id: idx, box: [sx, sy, width, height], type: region.type });
      });

      // Resize to 1280px max width
      const maxW = 1280;
      const scale = Math.min(1, maxW / canvas.width);
      const small = document.createElement('canvas');
      small.width = Math.floor(canvas.width * scale);
      small.height = Math.floor(canvas.height * scale);
      small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);

      const sanitizedDataUrl = small.toDataURL('image/jpeg', 0.65);

      // Collect interactive elements for LLM selector hints
      const elements = [];
      document.querySelectorAll('input, button, select, textarea, a').forEach(el => {
        const b = el.getBoundingClientRect();
        if (b.width === 0) return;
        elements.push({
          tag: el.tagName.toLowerCase(),
          type: el.type || null,
          id: el.id || null,
          name: el.name || null,
          placeholder: el.placeholder || null,
          text: el.innerText?.trim().slice(0, 30) || el.value?.slice(0, 30) || null,
          selector: el.id ? `#${el.id}` : el.name ? `[name="${el.name}"]` : el.type ? `input[type="${el.type}"]` : el.tagName.toLowerCase()
        });
      });

      resolve({
        sanitizedBase64: sanitizedDataUrl.split(',')[1],
        redactionManifest: {
          redactions: manifest,
          page_domain: window.location.hostname,
          page_title: document.title,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          total_redactions: manifest.length,
          dom_elements: elements
        },
        previewDataUrl: sanitizedDataUrl
      });
    };
    img.onerror = reject;
    img.src = rawDataUrl;
  });
}

function rectToObj(r) {
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

// ─── Message listener ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'SANITIZE') {
    sanitizeScreenshot(msg.rawDataUrl)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({ error: err.message }));
    return true;
  }
});

// Signal to background that content script is ready
chrome.runtime.sendMessage({ type: 'CONTENT_READY' });
