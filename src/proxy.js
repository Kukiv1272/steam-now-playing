import net from "node:net";

// Автоопределение локального прокси (v2rayN / clash и т.п.).
// Порядок кандидатов: явный SNP_PROXY / PROXY, затем переменные окружения
// (HTTPS_PROXY, HTTP_PROXY, ALL_PROXY), затем список известных локальных портов.
// Кандидат считается живым, если на нём открывается TCP-соединение. Результат
// кэшируется на несколько минут, чтобы не долбить порты каждый опрос.

const DEFAULT_PORTS = [10809, "socks5://127.0.0.1:10808", 7890, 7897, 1080, 2080, 8889];
const CACHE_TTL_MS = 5 * 60 * 1000;

function normalizeProxy(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (!/^[a-z]+:\/\//i.test(s)) s = "http://" + s;
  return s.replace(/\/+$/, "");
}

export function tcpAlive(host, port, timeout = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeout);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

let cache = { at: 0, url: null };

export async function detectProxy(ports = DEFAULT_PORTS) {
  const now = Date.now();
  if (cache.url !== null && now - cache.at < CACHE_TTL_MS) return cache.url;

  const candidates = [];
  for (const key of ["SNP_PROXY_OVERRIDE", "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"]) {
    const v = normalizeProxy(process.env[key]);
    if (v) candidates.push(v);
  }
  for (const port of ports) {
    candidates.push(typeof port === "string" ? port : `http://127.0.0.1:${port}`);
  }

  for (const url of [...new Set(candidates)]) {
    let host = "127.0.0.1";
    let port = 80;
    try {
      const u = new URL(url);
      host = u.hostname;
      port = Number(u.port) || (u.protocol === "https:" || u.protocol === "socks5:" ? 443 : 80);
    } catch {
      continue;
    }
    if (await tcpAlive(host, port)) {
      cache = { at: now, url };
      console.log(`[proxy] using ${url}`);
      return url;
    }
  }
  cache = { at: now, url: "" };
  return "";
}

// Сначала напрямую, при сетевой ошибке — через прокси. Бросаем первую ошибку,
// если и через прокси не вышло.
export async function withProxyFallback(fn, proxy) {
  try {
    return await fn(null);
  } catch (e1) {
    if (!proxy) throw e1;
    try {
      return await fn(proxy);
    } catch {
      throw e1;
    }
  }
}

// Сначала через прокси (для заблокированных источников), при ошибке — напрямую.
export async function withProxyFirst(fn, proxy) {
  if (proxy) {
    try {
      return await fn(proxy);
    } catch {}
  }
  return fn(null);
}
