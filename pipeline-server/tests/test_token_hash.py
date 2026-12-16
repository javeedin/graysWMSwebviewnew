"""API token storage: PBKDF2 hashes, no plain SHA-256, and init replaces an older token."""
import contextlib
import hashlib
import io
import json

from pipeline_server.config import ServerConfig, hash_token, token_is_legacy, token_matches


def test_hash_round_trip():
    h = hash_token("tok-123", iterations=1000)
    assert h.startswith("pbkdf2_sha256$1000$") and len(h.split("$")) == 4
    assert token_matches("tok-123", h) and not token_matches("tok-124", h)
    assert hash_token("tok-123", iterations=1000) != h  # a new salt every time
    assert not token_matches("tok-123", "") and not token_matches("tok-123", "garbage")


def test_legacy_sha256_never_matches_and_init_replaces_it(tmp_path, monkeypatch):
    monkeypatch.setenv("PIPELINE_HOME", str(tmp_path))
    monkeypatch.setenv("PIPELINE_SECRETS", "file")
    from pipeline_server.__main__ import main
    cfg = ServerConfig.load()
    cfg.api_token_sha256 = hashlib.sha256(b"old-token").hexdigest()
    cfg.save()
    assert token_is_legacy(cfg.api_token_sha256)
    assert not cfg.check_token(cfg.api_user, "old-token")
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        assert main(["init", "--yes", "--json", "--name", "X", "--control", "ords", "--ords-url", "https://x/ords/ai"]) == 0
    out = json.loads(buf.getvalue().strip().splitlines()[-1])
    assert out["api_token"]
    cfg2 = ServerConfig.load()
    assert not token_is_legacy(cfg2.api_token_sha256)
    assert cfg2.check_token(cfg2.api_user, out["api_token"]) and not cfg2.check_token(cfg2.api_user, "old-token")


def test_wrong_user_rejected_even_when_cached(tmp_path, monkeypatch):
    monkeypatch.setenv("PIPELINE_HOME", str(tmp_path))
    cfg = ServerConfig.load()
    tok = cfg.new_token()
    assert cfg.check_token(cfg.api_user, tok)
    assert not cfg.check_token("someone-else", tok)
    assert cfg.check_token(cfg.api_user, tok)
