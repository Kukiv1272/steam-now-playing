import { config } from "./config.js";
import { t } from "./i18n.js";
import { fetchJson } from "./net.js";
import { detectProxy, tcpAlive, withProxyFallback, withProxyFirst } from "./proxy.js";
import { resolveCover } from "./covers.js";

// Единый "now playing": { playing, title, artist, album, coverUrl, source }.
// Источники опрашиваются в порядке: stats.fm -> ListenBrainz -> last.fm
// (нужен хотя бы один ник в .env). Если ни один не сообщил "играет сейчас",
// возвращается первый трек с playing=false (для лога и карточки не нужен).
//
// Прокси определяется автоматически (src/proxy.js): часть источников
// (last.fm, ListenBrainz, Deezer) из некоторых регионов напрямую не ходит.
//
// Обложка: если источник не отдал её (или отдал заглушку / прокси-ссылку
// Cover Art Archive), трек прогоняется через цепочку поиска src/covers.js:
// Яндекс.Музыка -> iTunes -> Deezer.

// Заглушки источников (серый квадрат с нотой) — не считается обложкой.
const PLACEHOLDER_COVER_HASHES = new Set([
  "2a96cbd8b46e442fc41c2b86b821562f", // classic grey + note
]);

function isPlaceholderCover(url) {
  if (!url) return false;
  const m = url.match(/([0-9a-f]{32})(?:\.\w+)?(?:$|[/?])/i);
  return !!(m && PLACEHOLDER_COVER_HASHES.has(m[1].toLowerCase()));
}

// Если обложки нет (или это заглушка) — ищем настоящую по цепочке.
async function withCover(track, proxy) {
  if (!track) return track;
  if (isPlaceholderCover(track.coverUrl)) track = { ...track, coverUrl: "" };
  if (track.coverUrl && !/weserv\.nl|coverartarchive|archive\.org/.test(track.coverUrl)) return track;
  return resolveCover(track, proxy);
}

// ---- ListenBrainz: таймер доступности (источник часто блокируют целиком) ----

let lbBlockedUntil = 0;
let lbRetryStep = 0;

function lbAvailable() {
  return Date.now() >= lbBlockedUntil;
}

function lbMarkBlocked() {
  const waits = [60_000, 120_000, 300_000, 300_000];
  const wait = waits[Math.min(lbRetryStep, waits.length - 1)];
  lbRetryStep++;
  lbBlockedUntil = Date.now() + wait;
  return wait;
}

// SOCKS-порт, который обычно поднимает v2rayN; ListenBrainz ходит через него
// напрямую (http-коннектор к api.listenbrainz.org из РФ режется по TLS).
const SOCKS_PORT = 10808;

let statsfmDisabledFor = null;
let statsfmFails = 0;
let lastfmFails = 0;
let lbDisabledFor = null;
let lbFails = 0;

export async function getNowPlaying() {
  const proxy = await detectProxy();
  let candidate = null; // трек, который сейчас не играет (последний прослушанный)

  // stats.fm: 404 (нет ника / приватный профиль) не должен спамить каждый
  // опрос: после 5 подряд ошибок источник отключается до перезапуска
  // (или до смены STATSFM_USERNAME в .env — хот-релоад включает обратно)
  if (config.statsfm.username && statsfmDisabledFor !== config.statsfm.username) {
    try {
      const st = await withProxyFallback((p) => statsfmNowPlaying(config.statsfm.username, p), proxy);
      statsfmFails = 0;
      if (st && st.playing) return withCover(st, proxy);
      if (st) candidate = st;
    } catch (e) {
      statsfmFails++;
      if (statsfmFails === 1 || statsfmFails % 60 === 0) console.error("[stats.fm]", e.message);
      if (/HTTP 404/.test(e.message) && statsfmFails >= 5) {
        statsfmDisabledFor = config.statsfm.username;
        console.error(`[stats.fm] ${t("statsfm_disabled", { user: config.statsfm.username })}`);
      }
    }
  }

  // ListenBrainz: "играет сейчас" или последнее прослушивание (<=30 мин).
  // Постоянные ошибки (например 404 — нет такого ника) не должны спамить
  // каждый опрос: после 5 подряд источник отключается до перезапуска
  // (или до смены LISTENBRAINZ_USERNAME в .env — хот-релоад включает обратно)
  if (config.listenbrainz.username && lbDisabledFor !== config.listenbrainz.username && lbAvailable()) {
    try {
      const { pollListenbrainz } = await import("./listenbrainz.js");
      const socks = `socks5://127.0.0.1:${SOCKS_PORT}`;
      const candidates = [];
      if (await tcpAlive("127.0.0.1", SOCKS_PORT)) candidates.push(socks);
      if (proxy && proxy !== socks) candidates.push(proxy);
      candidates.push(""); // без прокси
      let lb = null;
      let lastErr = null;
      for (const p of candidates) {
        try {
          lb = await pollListenbrainz(config.listenbrainz.username, fetchJson, p);
          lastErr = null;
          if (p && p !== proxy) console.log(`[proxy] LB via ${p}`);
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (lastErr) throw lastErr;
      lbRetryStep = 0;
      lbFails = 0;
      if (lb && lb.playing) return withCover(lb, proxy);
      if (lb && !candidate) candidate = lb;
    } catch (e) {
      if (/timeout|aborted|ECONN|ETIMEDOUT|EHOSTUNREACH|ECONNRESET|JSON/i.test(String(e?.message))) {
        const wait = lbMarkBlocked();
        console.log(`[ListenBrainz] ${t("lb_unavailable", { message: e.message, minutes: Math.round(wait / 60000) })}`);
      } else if (!candidate) {
        lbFails++;
        if (lbFails === 1 || lbFails % 60 === 0) console.error("[ListenBrainz]", e.message);
        if (lbFails >= 5) {
          lbDisabledFor = config.listenbrainz.username;
          console.error(`[ListenBrainz] ${t("lb_disabled", { user: config.listenbrainz.username })}`);
        }
      }
    }
  }

  // last.fm: user.getRecentTracks&limit=1 (атрибут nowplaying)
  if (config.lastfm.apiKey && config.lastfm.username) {
    try {
      const lfmProxy = config.lastfm.proxy || proxy;
      const lf = await withProxyFirst((p) => lastfmNowPlaying(config.lastfm, p), lfmProxy);
      lastfmFails = 0;
      if (lf && lf.playing) return withCover(lf, proxy);
      if (lf && !candidate) candidate = lf;
    } catch (e) {
      lastfmFails++;
      if (lastfmFails === 1 || lastfmFails % 60 === 0) console.error("[last.fm]", e.message);
    }
  }

  // трек не играет — карточка не строится, обложку не ищем
  if (candidate) return candidate;
  return null;
}

// stats.fm: GET /users/{user}/streams/current
// item.track.image or item.track.albums[].image — handle several shapes defensively.
async function statsfmNowPlaying(username, proxy) {
  const j = await fetchJson(
    `https://api.stats.fm/api/v1/users/${encodeURIComponent(username)}/streams/current`,
    proxy || null
  );
  const item = j?.item;
  const track = item?.track;
  if (!track) return null;
  const artists = (track.artists || []).map((a) => a.name).filter(Boolean);
  // Альбом: в stats.fm API это albums[0].name (albumName встречается в старых
  // ответах/других эндпоинтах, поэтому оставляем как первый вариант)
  const album =
    track.albumName || (Array.isArray(track.albums) ? track.albums.map((a) => a.name).find(Boolean) : null) || "";
  const coverUrl =
    track.image ||
    (Array.isArray(track.albums) ? track.albums.map((a) => a.image).find(Boolean) : null) ||
    item.image ||
    "";
  return {
    playing: item.isPlaying === true,
    title: track.name || "",
    artist: artists.join(", "),
    album,
    coverUrl,
    source: "stats.fm",
  };
}

// last.fm: user.getRecentTracks&limit=1, nowplaying attr
async function lastfmNowPlaying({ apiKey, username }, proxy) {
  const url =
    `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(username)}` +
    `&api_key=${encodeURIComponent(apiKey)}&format=json&limit=1`;
  const track = (await fetchJson(url, proxy || null))?.recenttracks?.track;
  const one = Array.isArray(track) ? track[0] : track;
  if (!one) return null;
  const images = Array.isArray(one.image) ? one.image : [];
  const coverUrl = images.find((i) => i.size === "extralarge")?.["#text"] || images.at(-1)?.["#text"] || "";
  return {
    playing: one["@attr"]?.nowplaying === "true",
    title: one.name || "",
    artist: one.artist?.["#text"] || "",
    album: one.album?.["#text"] || "",
    coverUrl,
    source: "last.fm",
  };
}
