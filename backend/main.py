from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import httpx
import os
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("annotate")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

class AnnotationRequest(BaseModel):
    date: str
    value: float
    metric_mode: str  # "sales" or "profit"
    category_breakdown: dict  # { "Furniture": 500, "Technology": 300 }
    all_values: list  # list of all daily values for context

@app.post("/annotate")
async def annotate(req: AnnotationRequest):
    api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    if not api_key:
        logger.info("ANNOTATE date=%s value=%.2f => NO_API_KEY, using mock", req.date, req.value)
        return {"annotation": mock_annotation(req)}

    metric = req.metric_mode
    top_cat = max(req.category_breakdown, key=req.category_breakdown.get) if req.category_breakdown else "Unknown"
    avg = sum(req.all_values) / len(req.all_values) if req.all_values else 0
    pct_above = ((req.value - avg) / avg * 100) if avg else 0

    prompt = f"""You are a business analytics assistant. Analyze this sales data point and give a very short (max 15 words) business insight.

Date: {req.date}
{metric.capitalize()}: ${req.value:.2f}
vs daily average: ${avg:.2f} ({pct_above:+.1f}%)
Top category: {top_cat} (${req.category_breakdown.get(top_cat, 0):.2f})
All categories: {req.category_breakdown}

Give ONE short sentence explaining why this day might be notable. Be specific about the category and magnitude. No fluff."""

    logger.info("ANNOTATE date=%s value=%.2f => calling Claude API (anthropic)", req.date, req.value)
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": "claude-sonnet-4-6",
                    "max_tokens": 60,
                    "messages": [{"role": "user", "content": prompt}],
                },
                timeout=10.0,
            )
        logger.info("ANNOTATE date=%s => Claude HTTP %s", req.date, resp.status_code)
        data = resp.json()
        text = data.get("content", [{}])[0].get("text", "Notable day")
        logger.info("ANNOTATE date=%s => Claude OK: %r", req.date, text.strip()[:80])
        return {"annotation": text.strip()}
    except Exception as exc:
        logger.warning("ANNOTATE date=%s => Claude call failed (%s), using mock", req.date, exc)
        return {"annotation": mock_annotation(req)}

def mock_annotation(req):
    avg = sum(req.all_values) / len(req.all_values) if req.all_values else 0
    pct = ((req.value - avg) / avg * 100) if avg else 0
    top = max(req.category_breakdown, key=req.category_breakdown.get) if req.category_breakdown else "Unknown"
    direction = "peak" if req.value >= avg else "low"
    return f"{top} drove {direction} ({pct:+.0f}% vs avg)"

@app.get("/health")
def health():
    return {"status": "ok"}