// JSON-запрос с поддержкой HTTP- и SOCKS5-прокси. Для socks5 используется
// node:https + socks-proxy-agent (у fetch/undici SOCKS из коробки нет),
// для http — undici ProxyAgent.
export async function fetchJson(url, proxy, timeoutMs = 10000) {
  if (proxy && /^socks5:/i.test(proxy)) {
    const https = await import("node:https");
    const { SocksProxyAgent } = await import("socks-proxy-agent");
    const agent = new SocksProxyAgent(proxy);
    const body = await new Promise((resolve, reject) => {
      const req = https.get(url, { agent, headers: { "User-Agent": "steam-now-playing" }, timeout: timeoutMs }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
    });
    if (body.status !== 200) throw new Error(`HTTP ${body.status}`);
    return JSON.parse(body.text);
  }

  const opts = { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "steam-now-playing" } };
  if (proxy) {
    const { ProxyAgent } = await import("undici");
    opts.dispatcher = new ProxyAgent(proxy);
  }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
