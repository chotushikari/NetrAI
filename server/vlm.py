"""
vlm.py — VLM integration using Ollama (free, local, no API key needed)
Runs LLaVA locally on your machine via Ollama.
"""

import json
import base64
import requests

OLLAMA_URL = "http://localhost:11434/api/generate"
MODEL = "llava"   # change to "llava:13b" for better accuracy if your GPU can handle it

SYSTEM_PROMPT = """You are a browser automation agent. You receive sanitized screenshots where sensitive/PII regions have been redacted with black boxes labeled [PASSWORD], [PII_INPUT], [FACE], [AADHAAR], etc.

You must:
1. Understand the current state of the browser page from the sanitized screenshot
2. Determine the single best next action to complete the user's task
3. Return ONLY a JSON object — no explanation, no markdown

Redacted regions represent sensitive user data deliberately hidden for privacy. Do not ask about them.

Action format — return exactly one:
{"type": "click", "selector": "CSS_SELECTOR", "reason": "why"}
{"type": "type", "selector": "CSS_SELECTOR", "value": "text to type", "reason": "why"}
{"type": "scroll", "amount": 300, "reason": "why"}
{"type": "navigate", "url": "full URL", "reason": "why"}
{"type": "done", "reason": "task is complete"}
{"type": "ask_user", "question": "what you need from the user"}

Use specific CSS selectors — prefer id, name, aria-label over positional selectors.
"""

def get_next_action(
    sanitized_base64: str,
    redaction_manifest: dict,
    task: str,
    history: list
) -> dict:
    """Send sanitized screenshot to local LLaVA and get next action."""

    history_text = ""
    if history:
        history_text = "\n\nActions taken so far:\n" + "\n".join(
            f"  {i+1}. {json.dumps(a)}" for i, a in enumerate(history[-5:])
        )

    manifest_text = (
        f"\nRedacted regions: {redaction_manifest.get('total_redactions', 0)} "
        f"({', '.join(set(r['type'] for r in redaction_manifest.get('redactions', [])))})"
        if redaction_manifest.get('total_redactions', 0) > 0
        else "\nNo sensitive regions detected."
    )

    # Add DOM element hints so model uses correct selectors
    dom_elements = redaction_manifest.get('dom_elements', [])
    if dom_elements:
        dom_text = "\n\nPage elements (use these selectors exactly):\n" + "\n".join(
            f"  {el.get('selector')} — {el.get('tag')} type={el.get('type')} text='{el.get('text') or el.get('placeholder') or ''}'"
            for el in dom_elements[:15]
        )
        manifest_text += dom_text

    prompt = (
        f"{SYSTEM_PROMPT}\n\n"
        f"Task: {task}"
        f"{history_text}"
        f"{manifest_text}\n\n"
        f"What is the next single action? Reply with JSON only.\n"
        f"Use exact selectors from the page DOM such as input[name='fname'], input[name='lname'], input[type='submit']."
    )

    response = requests.post(OLLAMA_URL, json={
        "model": MODEL,
        "prompt": prompt,
        "images": [sanitized_base64],   # Ollama accepts base64 images directly
        "stream": False,
        "options": {
            "temperature": 0.1,         # low temp = more deterministic actions
            "num_predict": 150
        }
    }, timeout=120)

    response.raise_for_status()
    raw = response.json()["response"].strip()

    # Strip markdown code fences if model adds them
    if "```" in raw:
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]

    # Extract first JSON object from response
    start = raw.find("{")
    end = raw.rfind("}") + 1
    if start == -1 or end == 0:
        # Model didn't return JSON — default to asking user
        print(f"[VLM] Non-JSON response: {raw[:200]}")
        return {"type": "ask_user", "question": f"AI said: {raw[:200]}"}

    try:
        return json.loads(raw[start:end].strip())
    except json.JSONDecodeError as e:
        print(f"[VLM] JSON parse error: {e} | raw: {raw[:200]}")
        return {"type": "ask_user", "question": f"Could not parse AI response: {raw[:100]}"}
