"""Token/scope isolation between integrations.gmail.agent (readonly) and integrations.gmail.compose."""

import warnings

import integrations.gmail.agent.config as agent_config
import integrations.gmail.compose.config as compose_config


def test_compose_token_default_is_distinct_from_readonly_token(monkeypatch):
    monkeypatch.delenv("GMAIL_CREDS_PATH", raising=False)
    monkeypatch.delenv("GMAIL_TOKEN_PATH", raising=False)
    monkeypatch.delenv("TOKEN_PATH", raising=False)
    monkeypatch.delenv("GMAIL_SCOPES", raising=False)
    agent_config.get_settings.cache_clear()
    compose = compose_config.Settings()
    readonly = agent_config.get_settings()
    assert compose.token_path.name == "token-compose.json"
    assert compose.gmail_creds_path == compose_config.Path(__file__).resolve().parents[1] / "credentials.json"
    assert compose.database_path == compose_config.Path(__file__).resolve().parents[1] / "data" / "gmail_compose.db"
    assert compose.scopes == ["https://www.googleapis.com/auth/gmail.compose"]
    assert readonly.token_path.name == "token.json"
    assert compose.token_path.resolve() != readonly.token_path.resolve()
    assert compose_config.token_scope_warnings(compose) == []


def test_shared_token_path_is_warned_at_startup(monkeypatch, tmp_path):
    shared = tmp_path / "token.json"
    monkeypatch.setenv("TOKEN_PATH", str(shared))
    agent_config.get_settings.cache_clear()
    try:
        compose = compose_config.Settings()
        messages = compose_config.token_scope_warnings(compose)
        assert any("share the same OAuth token" in message for message in messages)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            compose_config.warn_on_token_scope_collision(compose)
        assert any(issubclass(w.category, RuntimeWarning) for w in caught)
    finally:
        agent_config.get_settings.cache_clear()


def test_readonly_scope_in_compose_is_warned(tmp_path):
    compose = compose_config.Settings(
        token_path=tmp_path / "token-compose.json",
        scopes=[compose_config.READONLY_SCOPE],
    )
    messages = compose_config.token_scope_warnings(compose)
    assert any("readonly scope" in message for message in messages)
