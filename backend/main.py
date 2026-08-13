from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import httpx
import os
import re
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

PLAIN_TEXT_INSTRUCTION = (
    "Respond in plain text only -- no markdown, no asterisks, no bold, no bullet points, no headers."
)

def strip_markdown(text: str) -> str:
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"\*(.*?)\*", r"\1", text)
    return text.replace("**", "").replace("*", "").strip()

async def call_claude(prompt: str, api_key: str, max_tokens: int = 60) -> str:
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
                "max_tokens": max_tokens,
                "messages": [{"role": "user", "content": prompt}],
            },
            timeout=10.0,
        )
    data = resp.json()
    text = data.get("content", [{}])[0].get("text", "").strip()
    return strip_markdown(text)


class AnnotationRequest(BaseModel):
    date: str
    value: float
    metric_mode: str  # "sales" or "profit"
    category_breakdown: dict  # { "Furniture": 500, "Technology": 300 }
    all_values: list  # list of all daily values for context
    region_breakdown: dict = {}  # { "West": 500, "South": 300 }
    sub_category_breakdown: dict = {}  # { "Chairs": 500, "Phones": 300 }
    avg_discount: float | None = None  # e.g. 0.18 for 18% average discount that day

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

    extra_context = ""
    if req.region_breakdown:
        top_region = max(req.region_breakdown, key=req.region_breakdown.get)
        extra_context += f"\nTop region: {top_region} (${req.region_breakdown.get(top_region, 0):.2f})"
    if req.sub_category_breakdown:
        top_subcat = max(req.sub_category_breakdown, key=req.sub_category_breakdown.get)
        extra_context += f"\nTop sub-category: {top_subcat} (${req.sub_category_breakdown.get(top_subcat, 0):.2f})"
    if req.avg_discount is not None:
        extra_context += f"\nAverage discount that day: {req.avg_discount * 100:.1f}%"

    prompt = f"""You are a business analytics assistant. Analyze this sales data point and give a very short (max 15 words) business insight.

Date: {req.date}
{metric.capitalize()}: ${req.value:.2f}
vs daily average: ${avg:.2f} ({pct_above:+.1f}%)
Top category: {top_cat} (${req.category_breakdown.get(top_cat, 0):.2f})
All categories: {req.category_breakdown}{extra_context}

Give ONE short sentence explaining why this day might be notable. Be specific about the category, region, or discounting and magnitude where relevant. No fluff. {PLAIN_TEXT_INSTRUCTION}"""

    logger.info("ANNOTATE date=%s value=%.2f => calling Claude API (anthropic)", req.date, req.value)
    try:
        text = await call_claude(prompt, api_key)
        logger.info("ANNOTATE date=%s => Claude OK: %r", req.date, text[:80])
        return {"annotation": text or "Notable day"}
    except Exception as exc:
        logger.warning("ANNOTATE date=%s => Claude call failed (%s), using mock", req.date, exc)
        return {"annotation": mock_annotation(req)}

def mock_annotation(req):
    avg = sum(req.all_values) / len(req.all_values) if req.all_values else 0
    pct = ((req.value - avg) / avg * 100) if avg else 0
    top = max(req.category_breakdown, key=req.category_breakdown.get) if req.category_breakdown else "Unknown"
    direction = "peak" if req.value >= avg else "low"

    detail = top
    if req.region_breakdown:
        top_region = max(req.region_breakdown, key=req.region_breakdown.get)
        detail += f" in {top_region}"
    if req.avg_discount is not None and req.avg_discount >= 0.2:
        detail += f" ({req.avg_discount * 100:.0f}% avg discount)"

    return f"{detail} drove {direction} ({pct:+.0f}% vs avg)"

class PeriodAnnotationRequest(BaseModel):
    period_type: str  # "week" or "month"
    period_label: str
    current_total: float
    metric_mode: str
    prior_total: float | None = None
    prior_year_total: float | None = None  # same period, one year prior (YoY)
    top_category: str | None = None
    top_region: str | None = None

@app.post("/annotate-period")
async def annotate_period(req: PeriodAnnotationRequest):
    api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    if not api_key:
        logger.info("ANNOTATE_PERIOD %s=%s => NO_API_KEY, using mock", req.period_type, req.period_label)
        return {"annotation": mock_period_annotation(req)}

    comparisons = []
    if req.prior_total:
        delta_pct = (req.current_total - req.prior_total) / abs(req.prior_total) * 100
        comparisons.append(f"vs prior {req.period_type}: ${req.prior_total:.2f} ({delta_pct:+.1f}%)")
    if req.prior_year_total:
        yoy_pct = (req.current_total - req.prior_year_total) / abs(req.prior_year_total) * 100
        comparisons.append(f"vs same {req.period_type} last year: ${req.prior_year_total:.2f} ({yoy_pct:+.1f}%)")
    comparison = "\n".join(comparisons) if comparisons else "No prior period to compare."

    prompt = f"""You are a business analytics assistant. Summarize this {req.period_type}'s performance in ONE short sentence (max 20 words).

Period: {req.period_label}
{req.metric_mode.capitalize()}: ${req.current_total:.2f}
{comparison}
Top category: {req.top_category or "Unknown"}
Top region: {req.top_region or "Unknown"}

Give ONE short trend sentence a data analyst could read at a glance. No fluff. {PLAIN_TEXT_INSTRUCTION}"""

    logger.info("ANNOTATE_PERIOD %s=%s => calling Claude API (anthropic)", req.period_type, req.period_label)
    try:
        text = await call_claude(prompt, api_key)
        logger.info("ANNOTATE_PERIOD %s=%s => Claude OK: %r", req.period_type, req.period_label, text[:80])
        return {"annotation": text or "Notable period"}
    except Exception as exc:
        logger.warning("ANNOTATE_PERIOD %s=%s => Claude call failed (%s), using mock", req.period_type, req.period_label, exc)
        return {"annotation": mock_period_annotation(req)}

def mock_period_annotation(req):
    parts = []
    if req.prior_total:
        delta_pct = (req.current_total - req.prior_total) / abs(req.prior_total) * 100
        direction = "up" if delta_pct >= 0 else "down"
        parts.append(f"{direction} {abs(delta_pct):.0f}% vs prior {req.period_type}")
    if req.prior_year_total:
        yoy_pct = (req.current_total - req.prior_year_total) / abs(req.prior_year_total) * 100
        yoy_direction = "up" if yoy_pct >= 0 else "down"
        parts.append(f"{yoy_direction} {abs(yoy_pct):.0f}% YoY")

    summary = ", ".join(parts) if parts else f"${req.current_total:.2f} total"
    detail = f"{req.period_type.capitalize()} {req.period_label}: {summary}"
    if req.top_category:
        detail += f", led by {req.top_category}"
    if req.top_region:
        detail += f" in {req.top_region}"
    return detail

@app.get("/health")
def health():
    return {"status": "ok"}