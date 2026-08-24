from pydantic import BaseModel
from typing import Optional, List, Any

class RedactionBox(BaseModel):
    id: int
    box: List[float]   # [x, y, width, height]
    type: str

class RedactionManifest(BaseModel):
    redactions: List[RedactionBox]
    page_domain: str
    page_title: str
    viewport: dict
    total_redactions: int
    dom_elements: Optional[List[Any]] = []

class AgentTickRequest(BaseModel):
    image: str                        # base64 JPEG, sanitized
    redaction_manifest: RedactionManifest
    task: str
    history: List[dict] = []

class AgentAction(BaseModel):
    type: str                         # click | type | scroll | navigate | done | ask_user
    selector: Optional[str] = None
    value: Optional[str] = None
    amount: Optional[int] = None
    url: Optional[str] = None
    question: Optional[str] = None
    reason: Optional[str] = None

class AgentTickResponse(BaseModel):
    action: AgentAction
    thoughts: Optional[str] = None
    latency_ms: Optional[int] = None
