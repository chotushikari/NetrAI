// sanitizer.js — DOM-based PII detection + canvas redaction

// PII field name/id/label patterns
const PII_PATTERNS = /name|email|phone|mobile|dob|birth|address|aadhaar|aadhar|pan\b|ssn|passport|card|cvv|otp|password|pincode|zip|gender|age|salary/i;

// Regex patterns to catch PII in visible text (applied after OCR)
const PII_REGEX = [
  { type: 'aadhaar',  re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
  { type: 'pan',      re: /\b[A-Z]{5}\d{4}[A-Z]\b/ },
  { type: 'phone',    re: /\b[6-9]\d{9}\b/ },
  { type: 'email',    re: /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i },
  { type: 'credit_card', re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
];

// ─── Main entry: returns sensitive bounding boxes from DOM ────────────────────
export function getDOMSensitiveRegions() {
  const regions = [];

  // 1. Password fields — always redact
  document.querySelectorAll('input[type="password"]').forEach(el => {
    const box = el.getBoundingClientRect();
    if (box.width > 0) regions.push({ box: rectToObj(box), type: 'password' });
  });

  // 2. PII-labelled inputs that have a value
  document.querySelectorAll('input:not([type="password"]):not([type="submit"]):not([type="button"]), textarea').forEach(el => {
    if (!el.value && !el.innerText) return;
    const label = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('autocomplete')]
      .filter(Boolean).join(' ');
    if (PII_PATTERNS.test(label)) {
      const box = el.getBoundingClientRect();
      if (box.width > 0) regions.push({ box: rectToObj(box), type: 'pii_input' });
    }
  });

  // 3. Autocomplete PII fields (browser-suggested)
  document.querySelectorAll('[autocomplete]').forEach(el => {
    const ac = el.getAttribute('autocomplete') || '';
    if (/cc-|tel|email|bday|sex|url|photo|given-name|family-name|street-address|postal-code/.test(ac)) {
      if (el.value) {
        const box = el.getBoundingClientRect();
        if (box.width > 0) regions.push({ box: rectToObj(box), type: 'autocomplete_pii' });
      }
    }
  });

  // 4. Sensitive visible text nodes (Aadhaar, PAN, phone etc on screen)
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

// ─── Apply redactions to an OffscreenCanvas / canvas ─────────────────────────
export function applyRedactions(canvas, regions) {
  const ctx = canvas.getContext('2d');
  const manifest = [];

  regions.forEach((region, idx) => {
    const { x, y, width, height } = region.box;
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;

    // Adjust for scroll position
    const rx = x + scrollX;
    const ry = y + scrollY;

    // Black box fill
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(rx, ry, width, height);

    // Label overlay (helps server understand what was redacted)
    ctx.fillStyle = '#e74c3c';
    ctx.font = `bold ${Math.min(12, height * 0.6)}px monospace`;
    ctx.fillText(`[${region.type.toUpperCase()}]`, rx + 4, ry + height * 0.65);

    manifest.push({
      id: idx,
      box: [rx, ry, width, height],
      type: region.type
    });
  });

  return manifest;
}

// ─── Resize canvas for transmission (saves bandwidth) ────────────────────────
export function resizeCanvas(sourceCanvas, maxWidth = 1024) {
  const scale = Math.min(1, maxWidth / sourceCanvas.width);
  const w = Math.floor(sourceCanvas.width * scale);
  const h = Math.floor(sourceCanvas.height * scale);

  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  small.getContext('2d').drawImage(sourceCanvas, 0, 0, w, h);
  return small;
}

// ─── Full sanitize pipeline ───────────────────────────────────────────────────
export async function sanitizeScreenshot(rawDataUrl) {
  // Load raw screenshot into canvas
  const img = await loadImage(rawDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);

  // Get sensitive regions from DOM
  const domRegions = getDOMSensitiveRegions();

  // Apply redactions
  const manifest = applyRedactions(canvas, domRegions);

  // Resize for transmission
  const small = resizeCanvas(canvas, 1280);

  // Export as JPEG (much smaller than PNG)
  const sanitizedDataUrl = small.toDataURL('image/jpeg', 0.65);
  const sanitizedBase64 = sanitizedDataUrl.split(',')[1];

  return {
    sanitizedBase64,
    redactionManifest: {
      redactions: manifest,
      page_domain: window.location.hostname,
      page_title: document.title,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      total_redactions: manifest.length
    },
    previewDataUrl: sanitizedDataUrl
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function rectToObj(domRect) {
  return {
    x: domRect.x,
    y: domRect.y,
    width: domRect.width,
    height: domRect.height
  };
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}
