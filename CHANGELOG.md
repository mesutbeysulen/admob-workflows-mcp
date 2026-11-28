# Changelog

## 0.1.0 — 2026-11-29

### Added
- MCP server with AdMob tools: `accounts_list`, `apps_list`, `ad_units_list`, `earnings_report`, `app_create`, `ad_unit_create`, `integration_guide`, `test_ad_units`, `app_ads_txt`, `store_checklist`.
- Creation falls back to AdMob console steps (`manual_required`) when Google has not granted the account API create access.
- `auth-setup` signs in with Google through a loopback OAuth flow with PKCE and stores the refresh token with owner-only permissions; `doctor` checks it.
- `admob-integration` skill for Claude Code and Codex, installed with `install-skill`.
