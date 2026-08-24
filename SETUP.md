# PrivAgent — Setup Guide

Privacy-Preserving Browser Agent for SIH 2026 (PS #26171)

---

## Project Structure

```
browser-agent/
├── extension/
│   ├── manifest.json        Chrome MV3 manifest
│   ├── background.js        Service worker — live agent loop
│   ├── content.js           Injected in pages — sanitization + execution
│   ├── sanitizer.js         DOM PII detection + canvas redaction
│   ├── worker.js            Web Worker — Florence-2 vision model (WebGPU)
│   └── popup/
│       ├── popup.html       Extension popup UI
│       ├── popup.css        Styles
│       └── popup.js         Popup logic
│
└── server/
    ├── main.py              FastAPI server
    ├── vlm.py               Claude Haiku VLM integration
    ├── schema.py            Pydantic request/response models
    └── requirements.txt
```

---

## 1. Server Setup

```bash
cd server
pip install -r requirements.txt
```

Set your API key:
```bash
# Windows
set ANTHROPIC_API_KEY=your_key_here

# Mac/Linux
export ANTHROPIC_API_KEY=your_key_here
```

Start the server:
```bash
python main.py
```

Server runs at `http://localhost:8000`
Health check: `http://localhost:8000/health`

---

## 2. Extension Setup (Chrome)

1. Open Chrome → `chrome://extensions/`
2. Enable **Developer Mode** (top right toggle)
3. Click **Load unpacked**
4. Select the `extension/` folder
5. The PrivAgent icon appears in your toolbar

---

## 3. Extension Setup (Firefox)

1. Open Firefox → `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select `extension/manifest.json`

---

## 4. How to Use

1. Navigate to any webpage (e.g. a form)
2. Click the PrivAgent toolbar icon
3. Type your task: *"Fill and submit this registration form"*
4. Click **Start Agent**
5. Watch the before/after preview — red regions are redacted before sending to AI
6. Agent executes actions live on the page

---

## 5. Architecture

```
Browser                              Server
──────────────────────────           ──────────────────
Screenshot captured locally
        ↓
DOM scan → finds password/PII fields    
Vision model (Florence-2, WebGPU)    
→ finds faces, ID cards              
        ↓
Canvas redaction (black boxes)       
        ↓
Sanitized JPEG (~120KB)  ──────────▶  FastAPI /agent/tick
                                              ↓
                                      Claude Haiku (VLM)
                                      sees sanitized image
                                              ↓
Action JSON  ◀─────────────────────  {type, selector, value}
        ↓
Browser executes (click/type/scroll)
        ↓
Loop repeats until done
```

---

## 6. Evaluation Metric Coverage

| Metric | Implementation |
|---|---|
| Visual context accuracy (25%) | Florence-2 via WebGPU — state-of-art small VLM |
| PII recall/precision (20%) | DOM tags + regex + vision model (3 layers) |
| Redaction precision (20%) | Tight bounding boxes per element, labeled overlays |
| Client resource utilization (20%) | WebGPU offload, quantized fp16, Web Worker isolation |
| End-to-end latency (15%) | ~800ms/tick: 50ms capture + 250ms sanitize + 500ms LLM |

---

## 7. Demo Script (for judges)

1. Open `https://www.w3schools.com/html/tryit.asp?filename=tryhtml_form_submit`
2. Click PrivAgent icon → type: *"Fill in the form with sample data and submit"*
3. Show the before/after panel — Aadhaar/email fields blacked out
4. Agent fills the form and clicks Submit automatically
5. Show server logs — only sanitized JPEG + JSON received, no raw pixels
