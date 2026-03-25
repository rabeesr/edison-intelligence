"""Basic API tests for Edison Intelligence."""
import os

import pytest
from starlette.testclient import TestClient

from server import app


@pytest.fixture
def client():
    return TestClient(app)


def test_status(client):
    """Status endpoint returns demo mode when keys missing."""
    r = client.get("/api/status")
    assert r.status_code == 200
    data = r.json()
    assert "demoMode" in data
    assert data["demoMode"] is True


def test_analyze_demo(client):
    """Analyze returns valid structure in demo mode."""
    r = client.post("/api/analyze", json={"text": "A machine learning patent classifier"})
    assert r.status_code == 200
    data = r.json()
    assert "keywords" in data
    assert "kindCodes" in data
    assert "cpcCodes" in data
    assert isinstance(data["keywords"], list)
    assert len(data["keywords"]) > 0


def test_search_demo(client):
    """Search returns list in demo mode."""
    r = client.post(
        "/api/search",
        json={
            "keywords": ["machine learning"],
            "kind_codes": [],
            "cpc_codes": [],
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert "results" in data
    assert isinstance(data["results"], list)
    assert len(data["results"]) > 0
    assert "patentNumber" in data["results"][0]
    assert "title" in data["results"][0]


def test_generate_claim_demo(client):
    """Generate-claim returns non-empty string in demo mode."""
    r = client.post(
        "/api/generate-claim",
        json={
            "invention_text": "A system for classifying patents using AI",
            "prior_art": [
                {
                    "patentNumber": "US12345678",
                    "title": "Test patent",
                    "assignee": "Test Inc",
                    "year": 2020,
                    "abstract": "A test abstract",
                }
            ],
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert "claims" in data
    assert len(data["claims"]) > 0
    assert "1." in data["claims"]


def test_validate_claims(client):
    """Validate-claims endpoint works."""
    claims = """1. A method comprising steps a and b.
2. The method of claim 1, wherein step a is performed first."""
    r = client.post("/api/validate-claims", json={"claims": claims})
    assert r.status_code == 200
    data = r.json()
    assert "valid" in data
    assert "issues" in data
    assert "claimCount" in data


def test_export_claims(client):
    """Export claims returns file."""
    claims = "1. A method comprising steps a and b."
    r = client.post("/api/export/claims", json={"format": "pdf", "claims": claims})
    assert r.status_code == 200
    assert "application/pdf" in r.headers.get("content-type", "")

    r2 = client.post("/api/export/claims", json={"format": "docx", "claims": claims})
    assert r2.status_code == 200
    assert "wordprocessingml" in r2.headers.get("content-type", "")


def test_serve_app(client):
    """Frontend is served."""
    r = client.get("/")
    assert r.status_code == 200
    assert "Edison" in r.text
