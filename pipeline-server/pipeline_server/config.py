"""Server settings: <PIPELINE_HOME>/config.json (no passwords - those live in secrets_store)."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
from dataclasses import asdict, dataclass, field
from pathlib import Path

DEFAULT_ORDS_AI = "https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP/WAREHOUSEMANAGEMENT/ai"
DEFAULT_PODS = {
    "PROD": "https://efmh.fa.em3.oraclecloud.com",
    "TEST": "https://efmh-test.fa.em3.oraclecloud.com",
}


TOKEN_HASH = "pbkdf2_sha256"
TOKEN_ITERATIONS = 600_000


def hash_token(token: str, iterations: int = TOKEN_ITERATIONS, salt: str = "") -> str:
    """'pbkdf2_sha256$<iterations>$<salt hex>$<hash hex>' - what config.json keeps instead of the token."""
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", token.encode(), bytes.fromhex(salt), iterations)
    return f"{TOKEN_HASH}${iterations}${salt}${dk.hex()}"


def token_matches(token: str, stored: str) -> bool:
    """True when the token belongs to the stored hash. An older plain-SHA-256 value never matches:
    make a new token (`new-token`, or "Connect this app" in the WMS app)."""
    try:
        kind, its, salt, _ = (stored or "").split("$")
        if kind != TOKEN_HASH:
            return False
        return hmac.compare_digest(hash_token(token, int(its), salt), stored)
    except ValueError:
        return False


def token_is_legacy(stored: str) -> bool:
    return bool(stored) and not stored.startswith(TOKEN_HASH + "$")


def home() -> Path:
    """Data folder: PIPELINE_HOME, else <pipeline-server>/data."""
    p = Path(os.environ.get("PIPELINE_HOME") or Path(__file__).resolve().parent.parent / "data")
    p.mkdir(parents=True, exist_ok=True)
    return p


@dataclass
class ControlConfig:
    # ords   = the WMS app's APEX gateway (ai/executequery + ai/executewrite) - nothing to install
    # oracle = direct connection to the APEX database (python-oracledb; password in the secrets store)
    # memory = demo / tests: in-memory tables seeded with sample pipelines
    driver: str = "ords"
    ords_ai_base: str = DEFAULT_ORDS_AI
    app_user: str = "PIPELINE_SERVER"
    dsn: str = ""                 # oracle: host:port/service, TNS descriptor or alias
    user: str = ""
    wallet_dir: str = ""
    timeout_s: int = 120


@dataclass
class FusionConfig:
    pods: dict = field(default_factory=lambda: dict(DEFAULT_PODS))
    default_pod: str = "PROD"
    username: str = ""            # password in the secrets store ("fusion")
    report_path: str = "/Custom/GraysWMS/QueryRunner.xdo"
    report_service_path: str = "/xmlpserver/services/v2/ReportService"
    timeout_s: int = 300
    retries: int = 2


@dataclass
class ServerConfig:
    server_name: str = "PIPELINE-SERVER"
    host: str = "0.0.0.0"
    port: int = 8000
    timezone: str = "Indian/Mauritius"
    api_user: str = "pipeline"
    api_token_sha256: str = ""    # the token itself is shown once by `init` / `new-token`
    poll_seconds: int = 30
    max_parallel: int = 4
    worker_mode: str = "process"  # process (each run in its own process - can be killed) | thread
    page_size: int = 5000
    full_load_cap: int = 200000   # rows read without an order key in one go
    control: ControlConfig = field(default_factory=ControlConfig)
    fusion: FusionConfig = field(default_factory=FusionConfig)

    # ── persistence ──
    @staticmethod
    def path() -> Path:
        return home() / "config.json"

    @classmethod
    def load(cls) -> "ServerConfig":
        p = cls.path()
        if not p.exists():
            return cls()
        raw = json.loads(p.read_text(encoding="utf-8"))
        cfg = cls(**{k: v for k, v in raw.items() if k not in ("control", "fusion") and k in cls.__dataclass_fields__})
        cfg.control = ControlConfig(**{k: v for k, v in raw.get("control", {}).items() if k in ControlConfig.__dataclass_fields__})
        cfg.fusion = FusionConfig(**{k: v for k, v in raw.get("fusion", {}).items() if k in FusionConfig.__dataclass_fields__})
        return cfg

    def save(self) -> None:
        self.path().write_text(json.dumps(asdict(self), indent=2), encoding="utf-8")

    # ── API token ──
    def new_token(self) -> str:
        token = secrets.token_urlsafe(24)
        self.api_token_sha256 = hash_token(token)
        self._ok_token = ""
        return token

    def check_token(self, user: str, token: str) -> bool:
        if self._match(user, token):
            return True
        # a new token made while the server runs (`new-token`, the WMS app's "Connect this app") counts at once
        if self._reload_token():
            return self._match(user, token)
        return False

    def _match(self, user: str, token: str) -> bool:
        if not self.api_token_sha256 or not token:
            return False
        ok_user = hmac.compare_digest((user or "").encode(), (self.api_user or "").encode())
        # PBKDF2 is slow on purpose; the token accepted last is kept in memory so polling stays cheap
        cached = getattr(self, "_ok_token", "") or ""
        if cached and hmac.compare_digest(token.encode(), cached.encode()):
            return ok_user
        ok_tok = token_matches(token, self.api_token_sha256)
        if ok_tok:
            self._ok_token = token
        return ok_user and ok_tok

    def _reload_token(self) -> bool:
        """True when config.json changed since the last look and holds a different token hash."""
        try:
            p = self.path()
            m = p.stat().st_mtime
            if m == getattr(self, "_token_mtime", None):
                return False
            self._token_mtime = m
            h = json.loads(p.read_text(encoding="utf-8")).get("api_token_sha256") or ""
            if h and h != self.api_token_sha256:
                self.api_token_sha256 = h
                self._ok_token = ""
                return True
        except (OSError, ValueError):
            pass
        return False
