v1.3.1 — fixes from the code review of the v1.3.0 port

- updater: the ZIP download now falls back to the auto-detected proxy when
  GitHub is unreachable directly (same as the API checks); the per-attempt
  AbortSignal no longer expires between the direct and proxied tries.
- sources: persistent ListenBrainz errors (e.g. HTTP 404 — no such user)
  no longer spam the log every poll: after 5 in a row the source is
  disabled until restart or until LISTENBRAINZ_USERNAME changes (.env
  hot-reload turns it back on). Network-blocked ListenBrainz keeps the
  1/2/5 min backoff.
- covers: the in-memory cover lookup cache is capped (500 entries), as the
  old fallback cache was.
- cleanup: dead code and stale comments removed (unused export, unused
  variable, wrong env var named in a comment).
