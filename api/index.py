"""Vercel serverless entry point — re-exports the FastAPI app from backend/server.py."""

import sys
import os

# Add the backend directory to the Python path so server.py imports work
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from server import app  # noqa: E402, F401
