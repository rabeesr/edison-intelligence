"""Run both the Next.js frontend and FastAPI backend for local development."""

import subprocess
import signal
import sys
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.join(ROOT, "backend")

procs: list[subprocess.Popen] = []


def cleanup(*_):
    for p in procs:
        p.terminate()
    for p in procs:
        p.wait()
    sys.exit(0)


signal.signal(signal.SIGINT, cleanup)
signal.signal(signal.SIGTERM, cleanup)

print("Starting FastAPI backend on :8000 ...")
procs.append(
    subprocess.Popen(
        ["uvicorn", "server:app", "--reload", "--port", "8000"],
        cwd=BACKEND,
    )
)

print("Starting Next.js frontend on :3000 ...")
procs.append(
    subprocess.Popen(
        ["npm", "run", "dev"],
        cwd=ROOT,
    )
)

# Wait for either process to exit
try:
    while True:
        for p in procs:
            ret = p.poll()
            if ret is not None:
                print(f"Process {p.args} exited with code {ret}, shutting down...")
                cleanup()
        import time
        time.sleep(0.5)
except KeyboardInterrupt:
    cleanup()
