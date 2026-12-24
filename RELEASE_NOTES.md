v1.3.0 — track detection synced with the Millennium plugin

- Sources now match the plugin logic: stats.fm -> ListenBrainz -> last.fm.
  ListenBrainz is new: "playing now", or the last listen within 30 min as a
  pause hint; on network blocks it backs off (1/2/5 min) instead of erroring
  every poll. `LISTENBRAINZ_USERNAME` in .env (or the first-run wizard).
- Cover lookup moved to the plugin chain: Yandex Music -> iTunes (album) ->
  Deezer (track) -> Deezer (album) -> iTunes (track). Every hit is verified
  against artist and album/title (spacing-insensitive: DJHRNYHORSE ==
  DJ HRNYHORSE), so a wrong cover never wins. Results are cached.
- Automatic local proxy detection (v2rayN/clash port sweep, 5-min cache):
  blocked sources (ListenBrainz, last.fm, GitHub, Deezer) go through it,
  everything else stays direct. LASTFM_PROXY / UPDATE_PROXY still override.
- Showcase upload now uses the proxy for the UGC-ingest host when TLS direct
  fails there ("invalid session id"), with a direct retry if the proxy dies.
- Cover/card cache dir is overridable via SNP_CACHE_DIR (used by the plugin);
  default stays next to the bot in cache/.
- --check-sites also probes ListenBrainz and Yandex Music.
