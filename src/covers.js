import { fetchJson } from "./net.js";

// Поиск обложки, когда источник скробблинга её не отдал (или отдал
// заглушку/прокси-ссылку Cover Art Archive). Цепочка источников:
//   Яндекс.Музыка -> iTunes (альбом) -> Deezer (трек) -> Deezer (альбом) -> iTunes (трек)
// Результат каждого шага проверяется по исполнителю и названию альбома/трека,
// чтобы не поставить обложку от чужого трека с похожим названием. Ответы
// кэшируются по ключу "исполнитель|альбом|трек".

const coverCache = new Map();
const COVER_CACHE_MAX = 500;

// Кеш ограничен: при долгоживущем боте не должен расти бесконечно.
function coverCacheSet(key, value) {
  if (coverCache.size >= COVER_CACHE_MAX && !coverCache.has(key)) {
    coverCache.delete(coverCache.keys().next().value);
  }
  coverCache.set(key, value);
}

function normText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^0-9a-zа-я\uac00-\ud7af\u3130-\u318f\u3041-\u3096\u30a1-\u30fa\u30fc\u4e00-\u9fff]+/g, " ")
    .trim();
}

function tokenSet(value) {
  const n = normText(value);
  return n ? n.split(" ") : [];
}

function hasAllTokens(hay, needle) {
  const need = tokenSet(needle);
  if (!need.length) return false;
  const have = new Set(tokenSet(hay));
  return need.every((t) => have.has(t));
}

// Совпадает ли исполнитель результата с одним из исполнителей трека.
// Сравниваем и с пробелами, и без (DJHRNYHORSE == DJ HRNYHORSE).
function artistMatches(resultArtist, artists) {
  const flat = normText(resultArtist).replace(/ /g, "");
  return artists.some((a) => {
    if (hasAllTokens(resultArtist, a)) return true;
    const needle = normText(a).replace(/ /g, "");
    return needle.length > 2 && flat.includes(needle);
  });
}

function albumTextMatches(resultName, names) {
  return names.some((n) => n && hasAllTokens(resultName, n));
}

function itunesArtwork(result) {
  const url = result?.artworkUrl100 || "";
  if (!url) return "";
  return url.replace(/\/\d+x\d+bb\.jpg$/, "/600x600bb.jpg");
}

// YouTube Music часто называет треки «тупорыло»: «Артист - Трек (альбом 2026)»,
// «Оригинал / Кавер - (cover)». Такой мусор ломает поиск обложки, поэтому
// строим очищенные варианты названия: убираем скобочные пометки ((cover),
// (feat...)), снимаем дубль артиста в начале, «X / Y» разбираем как два
// названия. Обычные названия остаются как есть.
function titleVariants(title, artists) {
  const out = [];
  const push = (s) => {
    const v = String(s || "")
      .replace(/[\(（\[「].*?[\)）\]」]/g, " ")
      .replace(/^[\s\-–—:\/]+|[\s\-–—:\/]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!v) return;
    const n = normText(v);
    if (!n) return;
    if (out.some((o) => normText(o) === n)) return;
    out.push(v);
  };
  const base = [title];
  for (const a of artists) {
    if (title.length > a.length && title.slice(0, a.length).toLowerCase() === a.toLowerCase()) {
      const rest = title.slice(a.length).replace(/^[\s\-–—:\/]+/, "");
      if (rest) base.push(rest);
    }
  }
  const expanded = [];
  for (const p of base) {
    expanded.push(p);
    if (p.includes("/")) for (const seg of p.split("/")) expanded.push(seg);
  }
  for (const p of expanded) push(p);
  return out.slice(0, 6);
}

async function deezerTrackCover(term, proxy, artists, titles) {
  if (!proxy) return "";
  try {
    const j = await fetchJson(
      `https://api.deezer.com/search?limit=15&q=${encodeURIComponent(term)}`,
      proxy,
      8000
    );
    for (const item of j?.data || []) {
      if (!artistMatches(item?.artist?.name, artists)) continue;
      if (titles.length && !titles.some((v) => hasAllTokens(item?.title, v))) continue;
      const url = item?.album?.cover_xl || item?.album?.cover_big || "";
      if (url) return url;
    }
  } catch {}
  return "";
}

async function deezerAlbumCover(term, proxy, artists, names) {
  if (!proxy) return "";
  try {
    const j = await fetchJson(
      `https://api.deezer.com/search/album?limit=15&q=${encodeURIComponent(term)}`,
      proxy,
      8000
    );
    for (const item of j?.data || []) {
      if (!artistMatches(item?.artist?.name, artists)) continue;
      if (!albumTextMatches(item?.title, names)) continue;
      const url = item.cover_xl || item.cover_big || "";
      if (url) return url;
    }
  } catch {}
  return "";
}

async function yandexCover(terms, artists, names, titles) {
  for (const term of terms) {
    try {
      const j = await fetchJson(
        `https://api.music.yandex.net/search?text=${encodeURIComponent(term)}&type=track&page=0`,
        null,
        8000
      );
      for (const item of j?.result?.tracks?.results || []) {
        const artistName = (item?.artists || []).map((a) => a?.name || "").join(", ");
        if (!artistMatches(artistName, artists)) continue;
        const album = (item?.albums || [])[0] || {};
        const trackName = item?.title || "";
        const albumName = album.title || "";
        if (titles.length && !(titles.some((v) => hasAllTokens(trackName, v)) || albumTextMatches(albumName, names))) continue;
        const raw = album.coverUri || item?.coverUri || "";
        if (!raw) continue;
        return `https://${raw.replace("%%", "1000x1000")}`;
      }
    } catch (e) {
      console.log(`[cover] yandex failed: ${e.message}`);
      return "";
    }
  }
  return "";
}

export async function resolveCover(track, proxy) {
  if (track.coverUrl && !/weserv\.nl|coverartarchive|archive\.org/.test(track.coverUrl)) return track;
  const title = track.title || "";
  const album = track.album || "";
  const artists = (track.artist || "")
    .split(/\s*(?:,| и | & | feat\. | feat | x | X )\s*/)
    .map((a) => a.trim())
    .filter(Boolean);
  const lead = artists[0] || "";
  if (!lead && !title) return track;

  const key = `${lead}|${album}|${title}`;
  if (coverCache.has(key)) {
    const cached = coverCache.get(key);
    return cached ? { ...track, coverUrl: cached } : track;
  }

  const variants = titleVariants(title, artists);
  const titles = variants.length ? variants : [title].filter(Boolean);
  const names = [album, ...titles].filter(Boolean);
  const terms = [];
  if (lead && album) terms.push(`${lead} ${album}`);
  for (const v of titles) if (lead) terms.push(`${lead} ${v}`);
  if (!lead && title) terms.push(title);
  const uniqTerms = [...new Set(terms)].slice(0, 8);

  const yandex = await yandexCover(uniqTerms, artists, names, titles);
  if (yandex) {
    coverCacheSet(key, yandex);
    console.log(`[cover] yandex: ${lead} — ${album || title}`);
    return { ...track, coverUrl: yandex };
  }

  for (const term of uniqTerms) {
    try {
      const j = await fetchJson(
        `https://itunes.apple.com/search?media=music&entity=album&limit=15&term=${encodeURIComponent(term)}`,
        proxy || null,
        8000
      );
      for (const r of j?.results || []) {
        if (!artistMatches(r.artistName, artists)) continue;
        if (!albumTextMatches(r.collectionName, names)) continue;
        const url = itunesArtwork(r);
        if (!url) continue;
        coverCacheSet(key, url);
        console.log(`[cover] itunes album: ${r.artistName} — ${r.collectionName}`);
        return { ...track, coverUrl: url };
      }
    } catch (e) {
      console.log(`[cover] itunes failed: ${e.message}`);
      break;
    }
  }

  for (const v of titles) {
    const term = `${lead} ${v}`.trim();
    const url = await deezerTrackCover(term, proxy, artists, [v]);
    if (url) {
      coverCacheSet(key, url);
      console.log(`[cover] deezer track: ${term.slice(0, 40)}`);
      return { ...track, coverUrl: url };
    }
  }

  for (const term of uniqTerms) {
    const url = await deezerAlbumCover(term, proxy, artists, names);
    if (url) {
      coverCacheSet(key, url);
      console.log(`[cover] deezer album: ${term.slice(0, 40)}`);
      return { ...track, coverUrl: url };
    }
  }

  for (const v of titles) {
    try {
      const term = `${lead} ${v}`.trim();
      const j = await fetchJson(
        `https://itunes.apple.com/search?media=music&entity=song&limit=15&term=${encodeURIComponent(term)}`,
        proxy || null,
        8000
      );
      for (const r of j?.results || []) {
        if (!artistMatches(r.artistName, artists)) continue;
        if (!hasAllTokens(r.trackName, v)) continue;
        const url = itunesArtwork(r);
        if (!url) continue;
        coverCacheSet(key, url);
        console.log(`[cover] itunes song: ${r.artistName} — ${r.trackName}`);
        return { ...track, coverUrl: url };
      }
    } catch {}
  }

  coverCacheSet(key, "");
  return track;
}
