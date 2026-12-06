import math
import os
import sqlite3
from pathlib import Path
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
import jwt

from .blockchain import verify_ledger_chain
from .rbac import has_permission

DB_PATH = Path(os.getenv("MEDVAULT_DB_PATH", "database/medvault.db"))
JWT_SECRET = os.getenv("JWT_SECRET", "medvault-dev-secret-change-in-production")

app = FastAPI(title="MedVault Smart Healthcare API (FastAPI Mirror)", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def get_current_user(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "medvault-fastapi", "db_exists": DB_PATH.exists()}


@app.get("/api/geocare/hospitals")
def list_hospitals(lat: float = 13.0827, lng: float = 80.2707, conn: sqlite3.Connection = Depends(get_db)):
    rows = [dict(r) for r in conn.execute("SELECT * FROM hospitals WHERE is_active = 1").fetchall()]
    for r in rows:
        dlat = math.radians(r["latitude"] - lat)
        dlng = math.radians(r["longitude"] - lng)
        a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat)) * math.cos(math.radians(r["latitude"])) * math.sin(dlng / 2) ** 2
        r["distance_km"] = round(6371.0 * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)
    rows.sort(key=lambda x: x["distance_km"])
    return {"hospitals": rows}


@app.get("/api/blockchain/verify")
def verify_chain(user=Depends(get_current_user), conn: sqlite3.Connection = Depends(get_db)):
    # Strictly enforced Super Admin only — patients and other roles are always blocked.
    if not has_permission(user.get("role", ""), "blockchain:verify"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Super Admin role required")
    return verify_ledger_chain(conn)
