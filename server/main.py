"""
main.py — FastAPI server for PrivAgent
Receives sanitized screenshots, queries VLM, returns actionable commands.
"""

import time
import json
import logging
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from schema import AgentTickRequest, AgentTickResponse, AgentAction
from vlm import get_next_action

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger(__name__)

app = FastAPI(title="PrivAgent Server", version="1.0.0")

# Allow requests from Chrome extension
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],          # restrict to extension origin in production
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)

# ─── Health check ─────────────────────────────────────────────────────────────
@app.get("/health")
def health():
    return {"status": "ok", "model": "claude-haiku-4-5-20251001"}

# ─── Main agent tick endpoint ─────────────────────────────────────────────────
@app.post("/agent/tick", response_model=AgentAction)
async def agent_tick(req: AgentTickRequest):
    start = time.time()

    log.info(
        f"Tick | task={req.task[:50]!r} | "
        f"redactions={req.redaction_manifest.total_redactions} | "
        f"history_len={len(req.history)}"
    )

    if not req.image:
        raise HTTPException(status_code=400, detail="No image provided")

    try:
        action_dict = get_next_action(
            sanitized_base64=req.image,
            redaction_manifest=req.redaction_manifest.model_dump(),
            task=req.task,
            history=req.history
        )
    except json.JSONDecodeError as e:
        log.error(f"VLM returned non-JSON: {e}")
        raise HTTPException(status_code=502, detail="VLM returned invalid JSON")
    except Exception as e:
        log.error(f"VLM error: {e}")
        raise HTTPException(status_code=502, detail=str(e))

    elapsed_ms = int((time.time() - start) * 1000)
    log.info(f"Action: {action_dict} | latency={elapsed_ms}ms")

    return AgentAction(**action_dict)

# ─── Debug endpoint: echo back redaction manifest ────────────────────────────
@app.post("/debug/manifest")
async def debug_manifest(req: AgentTickRequest):
    return {
        "redaction_manifest": req.redaction_manifest.model_dump(),
        "image_size_kb": round(len(req.image) * 3 / 4 / 1024, 1),
        "task": req.task,
        "history_len": len(req.history)
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
