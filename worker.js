// worker_cloudflare.js — VPN Trinh Hg v2.1
// Fix: Singbox Full Config (với DNS+Route+Inbounds) cho Self-Healing
// Fix: localStorage isolation bằng SITE_KEY prefix trong admin

export default {
  async fetch(request, env, ctx) {
    const CORS = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,HEAD,POST,OPTIONS,DELETE",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
    };
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: CORS });

    const url = new URL(request.url);
    const KV = env.VPN_KV_TEST || env.VPN_KV;

    if (!KV)
      return new Response("LỖI: Chưa kết nối kho KV", { status: 500, headers: CORS });

    const getP = (u, ...keys) => {
      for (const k of keys) { const v = u.searchParams.get(k); if (v) return v; }
      return null;
    };
    const okResp = () => new Response("OK", { headers: CORS });
    const b64e = (str) => {
      const bytes = new TextEncoder().encode(str);
      let bin = ""; bytes.forEach(b => (bin += String.fromCharCode(b)));
      return btoa(bin);
    };

    // ── Kích hoạt GitHub Actions ──────────────────────────────────────────
    if (url.pathname === "/api/trigger_github" && request.method === "POST") {
      try {
        const { repo, workflow } = await request.json();
        if (!env.GH_PAT) return new Response("Chưa cấu hình GH_PAT!", { status: 500, headers: CORS });
        const ghUrl = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`;
        const r = await fetch(ghUrl, {
          method: "POST",
          headers: {
            "Accept": "application/vnd.github.v3+json",
            "Authorization": `Bearer ${env.GH_PAT}`,
            "User-Agent": "Cloudflare-Worker"
          },
          body: JSON.stringify({ ref: "main" })
        });
        if (!r.ok) return new Response(await r.text(), { status: r.status, headers: CORS });
        return okResp();
      } catch (e) { return new Response(e.message, { status: 500, headers: CORS }); }
    }

    // ── Garbage Collection ────────────────────────────────────────────────
    if (url.pathname === "/api/gc" && request.method === "POST") {
      try {
        // v2.0: GLOBAL_ROUTER/GLOBAL_SUBS tự clean khi ghi đè
        // GC chỉ còn nhiệm vụ dọn các key legacy (MAP_, SUB_DATA_, LOCK_, ORIG_URL_)
        const legacyPrefixes = ["MAP_", "SUB_DATA_", "ORIG_URL_", "LOCK_"];
        let keysToDelete = [];
        let cursor = ""; 
        do {
          const list = await KV.list({ cursor: cursor || undefined });
          for (const key of list.keys) {
            if (legacyPrefixes.some(p => key.name.startsWith(p))) {
              keysToDelete.push(key.name);
            }
          }
          cursor = list.list_complete ? "" : (list.cursor || "");
        } while (cursor);

        for (let i = 0; i < keysToDelete.length; i += 50) {
          const chunk = keysToDelete.slice(i, i + 50);
          await Promise.all(chunk.map(k => KV.delete(k)));
        }
        return new Response(JSON.stringify({ deleted: keysToDelete.length, msg: "Legacy keys cleaned" }), {
          headers: { ...CORS, "Content-Type": "application/json" }, status: 200
        });
      } catch (e) { return new Response(e.message, { status: 500, headers: CORS }); }
    }

    // ── Sub /v1 /v2 ───────────────────────────────────────────────────────
    if (url.pathname.startsWith("/v1") || url.pathname.startsWith("/v2")) {
      const reqToken = getP(url, "OwO", "token");
      const ua = request.headers.get("User-Agent") || "";

      const isSingbox = /hiddify|sing-box|nekobox|nekoray/i.test(ua);
      const isClash = !isSingbox && /clash|meta|stash|surfboard|flclash|mihomo/i.test(ua);
      const isLiangxinPath = url.pathname.startsWith("/v1");

      const rh = new Headers({ ...CORS });
      rh.set("profile-title", "VPNTrinhHg");
      rh.set("profile-update-interval", "2");
      rh.set("Cache-Control", "no-store,no-cache,must-revalidate,max-age=0");
      rh.set("Access-Control-Expose-Headers", "profile-title,profile-update-interval,subscription-userinfo,Content-Disposition");

      const INFO_NAMES = [
        "🇻🇳 Truy cập web bên dưới",
        "🇻🇳 Để xem thêm gói khác",
        "🌐 Website: vpntrinhhg.pages.dev",
        "📞 Zalo: 0917678211",
      ];
      const VP = "vless://00000000-0000-0000-0000-000000000000@127.0.0.1:1?type=tcp#";

      const LOCKED_B64   = b64e([VP + encodeURIComponent("⛔ Tài khoản bị KHÓA"), VP + encodeURIComponent("📞 Zalo: 0917678211")].join("\n"));
      const LOCKED_YAML  = makeSimpleYaml(["⛔ Tai khoan bi KHOA", "📞 Zalo: 0917678211"]);
      const LOCKED_SB    = makeSimpleSingbox(["⛔ Tai khoan bi KHOA", "📞 Zalo: 0917678211"]);
      const DEAD_B64     = b64e(VP + encodeURIComponent("❌ Link không tồn tại - Zalo: 0917678211"));
      const DEAD_YAML    = makeSimpleYaml(["❌ Link khong ton tai - Zalo: 0917678211"]);
      const DEAD_SB      = makeSimpleSingbox(["❌ Link khong ton tai - Zalo: 0917678211"]);

      const respond = (body, fmt, info = "") => {
        if (info) rh.set("subscription-userinfo", info);
        if (fmt === "yaml") {
          rh.set("Content-Disposition", 'attachment; filename="VPNTrinhHg.yaml"');
          rh.set("Content-Type", "text/yaml; charset=utf-8");
        } else if (fmt === "singbox") {
          rh.set("Content-Disposition", 'attachment; filename="VPNTrinhHg.json"');
          rh.set("Content-Type", "application/json; charset=utf-8");
        } else {
          rh.set("Content-Type", "text/plain; charset=utf-8");
        }
        return new Response(body, { status: 200, headers: rh });
      };

      const getFmt = () => isSingbox ? "singbox" : (isClash ? "yaml" : "b64");
      const getDead = () => { const f = getFmt(); return respond(f === "singbox" ? DEAD_SB : (f === "yaml" ? DEAD_YAML : DEAD_B64), f); };
      const getLocked = () => { const f = getFmt(); return respond(f === "singbox" ? LOCKED_SB : (f === "yaml" ? LOCKED_YAML : LOCKED_B64), f); };

      if (!reqToken) return getDead();

      try {
        let routerObj = {};
        try { routerObj = JSON.parse(await KV.get("GLOBAL_ROUTER") || "{}"); } catch(e) {}

        const mapping = routerObj[reqToken];
        if (!mapping) return getDead();
        if (mapping.isLocked) return getLocked();

        const originToken = mapping.origTok;
        const origUrl = mapping.origUrl;

        let subsObj = {};
        try { subsObj = JSON.parse(await KV.get("GLOBAL_SUBS") || "{}"); } catch(e) {}

        const cachedData = subsObj[originToken];
        if (cachedData) {
          if (isSingbox && cachedData.body_singbox && cachedData.body_singbox.length > 500)
            return respond(cachedData.body_singbox, "singbox", cachedData.info);
          if (isClash && cachedData.body_yaml && cachedData.body_yaml.length > 200)
            return respond(cachedData.body_yaml, "yaml", cachedData.info);
          if (cachedData.body_b64 && cachedData.body_b64.length > 100)
            return respond(cachedData.body_b64.replace(/\s+/g, ""), "b64", cachedData.info);
        }

        // SELF-HEALING: Python chưa push kịp, Worker tự cào
        if (!origUrl) return getDead();
        const isLiangxin = origUrl.includes("liangxin");
        const r = await fetch(origUrl, {
          headers: { "User-Agent": "v2rayN/6.23" },
          cf: { cacheTtl: 0, cacheEverything: false }
        });
        if (!r.ok) return getDead();

        const rawB64 = (await r.text()).replace(/\s+/g, "");
        const ui = r.headers.get("subscription-userinfo") || "";
        if (!rawB64 || rawB64.length < 50) return getDead();

        const { newB64, yamlStr, singboxStr } = processB64(rawB64, INFO_NAMES, VP, isLiangxin);

        subsObj[originToken] = {
          body_b64: newB64,
          body_yaml: yamlStr,
          body_singbox: singboxStr,
          info: ui
        };
        ctx.waitUntil(KV.put("GLOBAL_SUBS", JSON.stringify(subsObj)));

        if (isSingbox) return (singboxStr && singboxStr.length > 500) ? respond(singboxStr, "singbox", ui) : getDead();
        if (isClash) return (yamlStr && yamlStr.length > 200) ? respond(yamlStr, "yaml", ui) : getDead();
        return respond(newB64, "b64", ui);

      } catch (e) {
        console.error("Sub error:", e.message);
        return getDead();
      }
    }

    // ── API: Push BATCH từ Python ─────────────────────────────────────────
    if (url.pathname === "/api/push_data_batch" && request.method === "POST") {
      try {
        const batchData = await request.text();
        await KV.put("GLOBAL_SUBS", batchData);
        return okResp();
      } catch (e) { return new Response(e.message, { status: 500, headers: CORS }); }
    }

    // ── API: Links (rebuild GLOBAL_ROUTER) ────────────────────────────────
    if (url.pathname === "/api/links") {
      if (request.method === "GET")
        return new Response(await KV.get("ALL_LINKS") || "[]", { headers: CORS });
      if (request.method === "POST") {
        const text = await request.text();
        await KV.put("ALL_LINKS", text);
        try {
          const links = JSON.parse(text);
          const globalRouter = {};
          for (const l of links) {
            try {
              const maskTok = getP(new URL(l.masked), "OwO", "token");
              const origTok = getP(new URL(l.orig), "OwO", "token");
              if (maskTok && origTok) {
                globalRouter[maskTok] = {
                  origTok,
                  origUrl: l.orig,
                  isLocked: !!l.isLocked
                };
              }
            } catch(e) {}
          }
          await KV.put("GLOBAL_ROUTER", JSON.stringify(globalRouter));
        } catch(e) { console.error("Router build error:", e.message); }
        return okResp();
      }
    }

    // ── API Admin phụ trợ ─────────────────────────────────────────────────
    const KV_MAP = {
      "/api/orders":        ["ALL_ORDERS",        "[]"],
      "/api/deadlinks":     ["DEAD_LINKS",        "[]"],
      "/api/cms":           ["ALL_CMS",           "{}"],
      "/api/devices":       ["ADMIN_DEVICES",     "[]"],
      "/api/accounts":      ["ALL_ACCOUNTS",      "[]"],
      "/api/data_requests": ["ALL_DATA_REQUESTS", "[]"],
    };
    for (const [path, [key, def]] of Object.entries(KV_MAP)) {
      if (url.pathname === path) {
        if (request.method === "GET")
          return new Response(await KV.get(key) || def, { headers: CORS });
        if (request.method === "POST") {
          await KV.put(key, await request.text());
          return okResp();
        }
        if (request.method === "DELETE") {
          await KV.delete(key);
          return okResp();
        }
      }
    }

    // ── Phục vụ Frontend ──────────────────────────────────────────────────
    try {
      return env.ASSETS.fetch(request);
    } catch (e) {
      return new Response("API Online - " + url.pathname, { status: 200, headers: CORS });
    }
  },
};

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function esc(s) { return (s || "").replace(/'/g, "''"); }

function makeSimpleYaml(names) {
  const mk = n => `    - { name: '${esc(n)}', type: vless, server: 127.0.0.1, port: 1, uuid: 00000000-0000-0000-0000-000000000000, udp: false }`;
  const nl = names.map(n => `'${esc(n)}'`).join(", ");
  return [
    "mixed-port: 7890", "allow-lan: false", "mode: rule", "log-level: info",
    "proxies:", ...names.map(mk),
    "proxy-groups:",
    `    - { name: 'VPN Trinh Hg', type: select, proxies: [${nl}] }`,
    "rules:", "    - 'MATCH,VPN Trinh Hg'",
  ].join("\n");
}

function makeSimpleSingbox(names) {
  // Full config đơn giản cho trạng thái locked/dead
  const outbounds = [
    { type: "selector", tag: "节点选择", outbounds: names },
    { type: "direct",   tag: "direct" },
    { type: "block",    tag: "block" },
    { type: "dns",      tag: "dns-out" },
  ];
  for (const n of names) {
    outbounds.push({
      type: "vless", tag: n, server: "127.0.0.1", server_port: 1,
      uuid: "00000000-0000-0000-0000-000000000000", packet_encoding: "xudp",
    });
  }
  return JSON.stringify({
    log: { level: "info" },
    inbounds: [{ type: "mixed", tag: "mixed-in", listen: "127.0.0.1", listen_port: 2080 }],
    outbounds,
    route: { rules: [{ outbound: "dns-out", protocol: "dns" }], final: "节点选择" }
  }, null, 2);
}

function decB64(str) {
  try {
    const pad = str.replace(/\s+/g, "") + "=".repeat((-str.length) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  } catch { return ""; }
}

function encB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ""; bytes.forEach(b => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

const INFO_SKIP = ["剩余流量", "距离下次重置", "套餐到期"];

function processB64(rawB64, infoNames, vp, isLiangxin) {
  const decoded = decB64(rawB64);
  if (!decoded) return { newB64: rawB64, yamlStr: "", singboxStr: "" };

  const lines = decoded.split("\n").map(l => l.trim()).filter(l => l.includes("://"));
  const newB64Lines = infoNames.map(n => vp + encodeURIComponent(n));
  const proxies = [];

  for (const line of lines) {
    if (line.includes("127.0.0.1")) continue;
    const name = line.includes("#") ? decodeURIComponent(line.split("#").slice(1).join("#")) : null;
    if (!name) continue;
    if (INFO_SKIP.some(k => name.includes(k))) continue;
    const newName = name.includes("VPNTrinhHg") ? name : name + " - VPNTrinhHg";
    const newLine = line.split("#")[0] + "#" + encodeURIComponent(newName);
    newB64Lines.push(newLine);
    const proxy = parseURI(newLine);
    if (proxy && proxy.server && proxy.name) proxies.push(proxy);
  }

  const newB64     = encB64(newB64Lines.join("\n"));
  const yamlStr    = proxies.length ? buildYaml(proxies, infoNames, isLiangxin) : "";
  const singboxStr = proxies.length ? buildSingboxFull(proxies, infoNames, isLiangxin) : "";
  return { newB64, yamlStr, singboxStr };
}

function parseURI(line) {
  try {
    const hi = line.lastIndexOf("#");
    const name = hi >= 0 ? decodeURIComponent(line.slice(hi + 1)) : "";
    const base = hi >= 0 ? line.slice(0, hi) : line;
    const u = new URL(base);
    const p = {}; u.searchParams.forEach((v, k) => { p[k] = v; });
    const proto = u.protocol.replace(":", "").toLowerCase();

    if (proto === "hysteria2" || proto === "hy2") {
      const proxy = {
        name, type: "hysteria2", server: u.hostname, port: parseInt(u.port) || 443,
        password: decodeURIComponent(u.username || ""), udp: true,
        "skip-cert-verify": p.insecure === "1",
      };
      if (p.sni)   proxy.sni   = p.sni;
      if (p.mport) proxy.mport = p.mport;
      return proxy;
    }
    if (proto === "vless") {
      const sec = p.security || "none", net = p.type || "tcp";
      const proxy = {
        name, type: "vless", server: u.hostname, port: parseInt(u.port) || 443,
        uuid: u.username || "", udp: true,
        tls: sec === "tls" || sec === "reality",
        "skip-cert-verify": p.insecure === "1",
      };
      if (p.flow) proxy.flow = p.flow;
      if (p.fp)   proxy["client-fingerprint"] = p.fp;
      if (p.sni)  proxy.servername = p.sni;
      if (sec === "reality") {
        const ro = {};
        if (p.pbk) ro["public-key"] = p.pbk;
        if (p.sid) ro["short-id"]   = p.sid;
        if (Object.keys(ro).length) proxy["reality-opts"] = ro;
      }
      if (net === "ws") {
        proxy.network = "ws";
        proxy["ws-opts"] = {
          path: decodeURIComponent(p.path || "/"),
          headers: { Host: p.host || u.hostname }
        };
      } else if (net === "grpc") {
        proxy.network = "grpc";
        proxy["grpc-opts"] = { "grpc-service-name": p.serviceName || "" };
      }
      return proxy;
    }
    if (proto === "trojan") {
      return {
        name, type: "trojan", server: u.hostname, port: parseInt(u.port) || 443,
        password: decodeURIComponent(u.username || ""), udp: true,
        "skip-cert-verify": p.allowInsecure === "1",
        ...(p.sni ? { sni: p.sni } : {}),
      };
    }
  } catch {}
  return null;
}

// ── Singbox Full Config (cho Self-Healing và Python) ─────────────────────
function buildSingboxFull(proxies, infoNames, isLiangxin) {
  const realNames = proxies.map(p => p.name);
  const activeRules = isLiangxin ? LIANGXIN_RULES : DJJC_RULES;

  // DNS
  const dns = {
    servers: [
      { tag: "proxy-dns", address: "https://8.8.8.8/dns-query", detour: "节点选择" },
      { tag: "direct-dns", address: "https://223.5.5.5/dns-query", detour: "direct" },
      { tag: "block-dns", address: "rcode://success" }
    ],
    rules: [
      { outbound: "any", server: "direct-dns" },
      { clash_mode: "Direct", server: "direct-dns" },
      { clash_mode: "Global", server: "proxy-dns" },
    ],
    final: "proxy-dns",
    independent_cache: true
  };

  // Inbounds
  const inbounds = [
    {
      type: "mixed", tag: "mixed-in",
      listen: "127.0.0.1", listen_port: 2080,
      sniff: true, sniff_override_destination: true
    },
    {
      type: "tun", tag: "tun-in",
      inet4_address: "172.19.0.1/30",
      inet6_address: "fdfe:dcba:9876::1/126",
      mtu: 9000, auto_route: true, strict_route: true,
      sniff: true, sniff_override_destination: true,
      domain_strategy: "prefer_ipv4"
    }
  ];

  // Outbounds
  const outbounds = [
    {
      type: "selector", tag: "节点选择",
      outbounds: ["自动选择", ...realNames],
      default: "自动选择"
    },
    {
      type: "urltest", tag: "自动选择",
      outbounds: realNames,
      url: "https://www.gstatic.com/generate_204",
      interval: "1m", tolerance: 50, idle_timeout: "30m"
    },
    { type: "direct", tag: "direct" },
    { type: "block",  tag: "block" },
    { type: "dns",    tag: "dns-out" }
  ];

  // Info nodes
  infoNames.forEach((n, i) => outbounds.push({
    type: "vless", tag: `${n} § ${i}`,
    server: "127.0.0.1", server_port: 1,
    uuid: "00000000-0000-0000-0000-000000000000",
    packet_encoding: "xudp"
  }));

  // Real proxies
  for (const p of proxies) {
    const sb = proxyToSingbox(p);
    if (sb) outbounds.push(sb);
  }

  // Route rules — gom nhóm để tối ưu
  const direct_domain = [], direct_suffix = [], direct_kw = [], direct_ip = [], direct_geoip = [];
  const proxy_domain  = [], proxy_suffix  = [], proxy_kw  = [], proxy_ip  = [];
  const block_domain  = [], block_suffix  = [], block_kw  = [];

  for (const rule_str of activeRules) {
    const parts = rule_str.split(",");
    if (parts.length < 3) continue;
    const [rtype, value, target] = [parts[0], parts[1], parts[2]];
    const isDirect = target === "DIRECT";
    const isBlock  = target === "REJECT" || target === "REJECT-DROP";

    if (rtype === "DOMAIN") {
      if (isDirect) direct_domain.push(value);
      else if (isBlock) block_domain.push(value);
      else proxy_domain.push(value);
    } else if (rtype === "DOMAIN-SUFFIX") {
      if (isDirect) direct_suffix.push(value);
      else if (isBlock) block_suffix.push(value);
      else proxy_suffix.push(value);
    } else if (rtype === "DOMAIN-KEYWORD") {
      if (isDirect) direct_kw.push(value);
      else if (isBlock) block_kw.push(value);
      else proxy_kw.push(value);
    } else if (rtype === "IP-CIDR" || rtype === "IP-CIDR6") {
      if (isDirect) direct_ip.push(value);
      else proxy_ip.push(value);
    } else if (rtype === "GEOIP") {
      if (isDirect) direct_geoip.push(value.toLowerCase());
    }
  }

  const routeRules = [{ protocol: "dns", outbound: "dns-out" }];

  if (block_domain.length || block_suffix.length || block_kw.length) {
    const r = { outbound: "block" };
    if (block_domain.length)  r.domain         = block_domain;
    if (block_suffix.length)  r.domain_suffix   = block_suffix;
    if (block_kw.length)      r.domain_keyword  = block_kw;
    routeRules.push(r);
  }
  if (direct_domain.length || direct_suffix.length || direct_kw.length) {
    const r = { outbound: "direct" };
    if (direct_domain.length) r.domain         = direct_domain;
    if (direct_suffix.length) r.domain_suffix   = direct_suffix;
    if (direct_kw.length)     r.domain_keyword  = direct_kw;
    routeRules.push(r);
  }
  if (direct_ip.length)    routeRules.push({ ip_cidr: direct_ip, outbound: "direct" });
  if (direct_geoip.length) routeRules.push({ geoip: direct_geoip, outbound: "direct" });
  if (proxy_domain.length || proxy_suffix.length || proxy_kw.length) {
    const r = { outbound: "节点选择" };
    if (proxy_domain.length) r.domain        = proxy_domain;
    if (proxy_suffix.length) r.domain_suffix  = proxy_suffix;
    if (proxy_kw.length)     r.domain_keyword = proxy_kw;
    routeRules.push(r);
  }
  if (proxy_ip.length) routeRules.push({ ip_cidr: proxy_ip, outbound: "节点选择" });
  routeRules.push({ geoip: ["cn"], outbound: "direct" });

  return JSON.stringify({
    log: { level: "info", timestamp: true },
    dns,
    inbounds,
    outbounds,
    route: {
      rules: routeRules,
      final: "节点选择",
      auto_detect_interface: true,
      override_android_vpn: true
    },
    experimental: {
      cache_file: { enabled: true, path: "cache.db", store_fakeip: true },
      clash_api: { external_controller: "127.0.0.1:9090", external_ui: "ui", secret: "" }
    }
  }, null, 2);
}

function proxyToSingbox(p) {
  const out = {
    type: p.type === "hy2" ? "hysteria2" : p.type,
    tag: p.name,
    server: p.server,
    server_port: parseInt(p.port)
  };
  if (p.type === "vless") {
    out.uuid = p.uuid || "";
    out.packet_encoding = "xudp";
    if (p.flow) out.flow = p.flow;
    if (p.tls) {
      const tls = { enabled: true };
      if (p.servername)             tls.server_name = p.servername;
      if (p["client-fingerprint"])  tls.utls = { enabled: true, fingerprint: p["client-fingerprint"] };
      if (p["skip-cert-verify"])    tls.insecure = true;
      if (p["reality-opts"])        tls.reality = {
        enabled: true,
        public_key: p["reality-opts"]["public-key"] || "",
        short_id:   p["reality-opts"]["short-id"] || ""
      };
      out.tls = tls;
    }
    if (p.network === "ws") {
      out.transport = {
        type: "ws",
        path: p["ws-opts"]?.path || "/",
        headers: p["ws-opts"]?.headers || {},
        max_early_data: 2048,
        early_data_header_name: "Sec-WebSocket-Protocol"
      };
    } else if (p.network === "grpc") {
      out.transport = { type: "grpc", service_name: p["grpc-opts"]?.["grpc-service-name"] || "" };
    }
  } else if (p.type === "hysteria2" || p.type === "hy2" || p.type === "trojan") {
    if (p.type === "hysteria2" || p.type === "hy2") out.type = "hysteria2";
    out.password = p.password || "";
    const tls = { enabled: true };
    if (p.sni)                  tls.server_name = p.sni;
    if (p["skip-cert-verify"])  tls.insecure = true;
    out.tls = tls;
  } else return null;
  return out;
}

function proxyToInline(p) {
  const parts = [];
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === "boolean") parts.push(`${k}: ${v}`);
    else if (typeof v === "object" && v !== null) {
      const inner = Object.entries(v).map(([ik, iv]) =>
        typeof iv === "object"
          ? `${ik}: {${Object.entries(iv).map(([a, b]) => `${a}: '${esc(String(b))}'`).join(", ")}}`
          : `${ik}: '${esc(String(iv))}'`
      ).join(", ");
      parts.push(`${k}: {${inner}}`);
    } else if (typeof v === "number") parts.push(`${k}: ${v}`);
    else parts.push(`${k}: '${esc(String(v))}'`);
  }
  return `    - { ${parts.join(", ")} }`;
}

const LIANGXIN_DNS_STR = `dns:\n    enable: true\n    ipv6: false\n    default-nameserver: [223.5.5.5, 119.29.29.29, 114.114.114.114]\n    enhanced-mode: fake-ip\n    fake-ip-range: 198.18.0.1/16\n    use-hosts: true\n    respect-rules: true\n    proxy-server-nameserver: [223.5.5.5, 119.29.29.29, 114.114.114.114]\n    nameserver: [223.5.5.5, 119.29.29.29, 114.114.114.114]\n    fallback: [1.1.1.1, 8.8.8.8]\n    fallback-filter: { geoip: true, geoip-code: CN, geosite: [gfw], ipcidr: [240.0.0.0/4], domain: [+.google.com, +.facebook.com, +.youtube.com] }`;
const DJJC_DNS_STR = `dns:\n    enable: true\n    ipv6: false\n    default-nameserver: [223.5.5.5, 119.29.29.29]\n    enhanced-mode: fake-ip\n    fake-ip-range: 198.18.0.1/16\n    use-hosts: true\n    nameserver: ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query']\n    fallback: ['https://doh.dns.sb/dns-query', 'https://dns.cloudflare.com/dns-query', 'https://dns.twnic.tw/dns-query', 'tls://8.8.4.4:853']\n    fallback-filter: { geoip: true, ipcidr: [240.0.0.0/4, 0.0.0.0/32] }`;

const LIANGXIN_RULES = ["IP-CIDR,1.1.1.1/32,VPN Trinh Hg,no-resolve","IP-CIDR,8.8.8.8/32,VPN Trinh Hg,no-resolve","DOMAIN-SUFFIX,services.googleapis.cn,VPN Trinh Hg","DOMAIN-SUFFIX,xn--ngstr-lra8j.com,VPN Trinh Hg","DOMAIN,safebrowsing.urlsec.qq.com,DIRECT","DOMAIN,safebrowsing.googleapis.com,DIRECT","DOMAIN,developer.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,digicert.com,VPN Trinh Hg","DOMAIN,ocsp.apple.com,VPN Trinh Hg","DOMAIN,ocsp.comodoca.com,VPN Trinh Hg","DOMAIN,ocsp.usertrust.com,VPN Trinh Hg","DOMAIN,ocsp.sectigo.com,VPN Trinh Hg","DOMAIN,ocsp.verisign.net,VPN Trinh Hg","DOMAIN-SUFFIX,apple-dns.net,VPN Trinh Hg","DOMAIN,testflight.apple.com,VPN Trinh Hg","DOMAIN,sandbox.itunes.apple.com,VPN Trinh Hg","DOMAIN,itunes.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,apps.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,blobstore.apple.com,VPN Trinh Hg","DOMAIN,cvws.icloud-content.com,VPN Trinh Hg","DOMAIN-SUFFIX,mzstatic.com,DIRECT","DOMAIN-SUFFIX,itunes.apple.com,DIRECT","DOMAIN-SUFFIX,icloud.com,DIRECT","DOMAIN-SUFFIX,icloud-content.com,DIRECT","DOMAIN-SUFFIX,me.com,DIRECT","DOMAIN-SUFFIX,aaplimg.com,DIRECT","DOMAIN-SUFFIX,cdn20.com,DIRECT","DOMAIN-SUFFIX,cdn-apple.com,DIRECT","DOMAIN-SUFFIX,akadns.net,DIRECT","DOMAIN-SUFFIX,akamaiedge.net,DIRECT","DOMAIN-SUFFIX,edgekey.net,DIRECT","DOMAIN-SUFFIX,mwcloudcdn.com,DIRECT","DOMAIN-SUFFIX,mwcname.com,DIRECT","DOMAIN-SUFFIX,apple.com,DIRECT","DOMAIN-SUFFIX,apple-cloudkit.com,DIRECT","DOMAIN-SUFFIX,apple-mapkit.com,DIRECT","DOMAIN,cn.bing.com,DIRECT","DOMAIN-SUFFIX,126.com,DIRECT","DOMAIN-SUFFIX,126.net,DIRECT","DOMAIN-SUFFIX,127.net,DIRECT","DOMAIN-SUFFIX,163.com,DIRECT","DOMAIN-KEYWORD,alicdn,DIRECT","DOMAIN-KEYWORD,alipay,DIRECT","DOMAIN-KEYWORD,taobao,DIRECT","DOMAIN-KEYWORD,baidu,DIRECT","DOMAIN-SUFFIX,bilibili.com,DIRECT","DOMAIN-SUFFIX,bilivideo.com,DIRECT","DOMAIN-SUFFIX,qq.com,DIRECT","DOMAIN-SUFFIX,weibo.com,DIRECT","DOMAIN-SUFFIX,zhihu.com,DIRECT","DOMAIN-SUFFIX,microsoft.com,DIRECT","DOMAIN-SUFFIX,microsoftonline.com,DIRECT","DOMAIN-SUFFIX,office.com,DIRECT","DOMAIN-SUFFIX,office365.com,DIRECT","DOMAIN-KEYWORD,amazon,VPN Trinh Hg","DOMAIN-KEYWORD,google,VPN Trinh Hg","DOMAIN-KEYWORD,gmail,VPN Trinh Hg","DOMAIN-KEYWORD,youtube,VPN Trinh Hg","DOMAIN-KEYWORD,facebook,VPN Trinh Hg","DOMAIN-SUFFIX,fb.me,VPN Trinh Hg","DOMAIN-SUFFIX,fbcdn.net,VPN Trinh Hg","DOMAIN-KEYWORD,twitter,VPN Trinh Hg","DOMAIN-KEYWORD,instagram,VPN Trinh Hg","DOMAIN-KEYWORD,dropbox,VPN Trinh Hg","DOMAIN-SUFFIX,twimg.com,VPN Trinh Hg","DOMAIN-KEYWORD,blogspot,VPN Trinh Hg","DOMAIN-SUFFIX,youtu.be,VPN Trinh Hg","DOMAIN-KEYWORD,whatsapp,VPN Trinh Hg","DOMAIN-SUFFIX,telegra.ph,VPN Trinh Hg","DOMAIN-SUFFIX,telegram.org,VPN Trinh Hg","DOMAIN-KEYWORD,admarvel,REJECT","DOMAIN-KEYWORD,admaster,REJECT","DOMAIN-KEYWORD,adsage,REJECT","DOMAIN-KEYWORD,adwords,REJECT","DOMAIN-KEYWORD,adservice,REJECT","DOMAIN-SUFFIX,appsflyer.com,REJECT","DOMAIN-SUFFIX,doubleclick.net,REJECT","DOMAIN-KEYWORD,umeng,REJECT","DOMAIN-KEYWORD,usage,REJECT","IP-CIDR,91.108.4.0/22,VPN Trinh Hg,no-resolve","IP-CIDR,91.108.8.0/21,VPN Trinh Hg,no-resolve","IP-CIDR,91.108.16.0/22,VPN Trinh Hg,no-resolve","IP-CIDR,91.108.56.0/22,VPN Trinh Hg,no-resolve","IP-CIDR,149.154.160.0/20,VPN Trinh Hg,no-resolve","DOMAIN-SUFFIX,local,DIRECT","IP-CIDR,127.0.0.0/8,DIRECT","IP-CIDR,172.16.0.0/12,DIRECT","IP-CIDR,192.168.0.0/16,DIRECT","IP-CIDR,10.0.0.0/8,DIRECT","IP-CIDR,100.64.0.0/10,DIRECT","GEOIP,CN,DIRECT","MATCH,VPN Trinh Hg"];
const DJJC_RULES = ["DOMAIN-SUFFIX,services.googleapis.cn,VPN Trinh Hg","DOMAIN-SUFFIX,xn--ngstr-lra8j.com,VPN Trinh Hg","DOMAIN,safebrowsing.urlsec.qq.com,DIRECT","DOMAIN,safebrowsing.googleapis.com,DIRECT","DOMAIN,developer.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,digicert.com,VPN Trinh Hg","DOMAIN,ocsp.apple.com,VPN Trinh Hg","DOMAIN,ocsp.comodoca.com,VPN Trinh Hg","DOMAIN,ocsp.usertrust.com,VPN Trinh Hg","DOMAIN,ocsp.sectigo.com,VPN Trinh Hg","DOMAIN,ocsp.verisign.net,VPN Trinh Hg","DOMAIN-SUFFIX,apple-dns.net,VPN Trinh Hg","DOMAIN,testflight.apple.com,VPN Trinh Hg","DOMAIN,sandbox.itunes.apple.com,VPN Trinh Hg","DOMAIN,itunes.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,apps.apple.com,VPN Trinh Hg","DOMAIN-SUFFIX,blobstore.apple.com,VPN Trinh Hg","DOMAIN,cvws.icloud-content.com,VPN Trinh Hg","DOMAIN-SUFFIX,mzstatic.com,DIRECT","DOMAIN-SUFFIX,icloud.com,DIRECT","DOMAIN-SUFFIX,apple.com,DIRECT","DOMAIN-KEYWORD,alicdn,DIRECT","DOMAIN-KEYWORD,alipay,DIRECT","DOMAIN-KEYWORD,taobao,DIRECT","DOMAIN-KEYWORD,baidu,DIRECT","DOMAIN-SUFFIX,bilibili.com,DIRECT","DOMAIN-SUFFIX,qq.com,DIRECT","DOMAIN-SUFFIX,weibo.com,DIRECT","DOMAIN-SUFFIX,zhihu.com,DIRECT","DOMAIN-SUFFIX,microsoft.com,DIRECT","DOMAIN-SUFFIX,office.com,DIRECT","DOMAIN-KEYWORD,amazon,VPN Trinh Hg","DOMAIN-KEYWORD,google,VPN Trinh Hg","DOMAIN-KEYWORD,gmail,VPN Trinh Hg","DOMAIN-KEYWORD,youtube,VPN Trinh Hg","DOMAIN-KEYWORD,facebook,VPN Trinh Hg","DOMAIN-SUFFIX,fb.me,VPN Trinh Hg","DOMAIN-SUFFIX,fbcdn.net,VPN Trinh Hg","DOMAIN-KEYWORD,twitter,VPN Trinh Hg","DOMAIN-KEYWORD,instagram,VPN Trinh Hg","DOMAIN-KEYWORD,dropbox,VPN Trinh Hg","DOMAIN-SUFFIX,twimg.com,VPN Trinh Hg","DOMAIN-SUFFIX,youtu.be,VPN Trinh Hg","DOMAIN-KEYWORD,whatsapp,VPN Trinh Hg","DOMAIN-SUFFIX,telegra.ph,VPN Trinh Hg","DOMAIN-SUFFIX,telegram.org,VPN Trinh Hg","DOMAIN-KEYWORD,admarvel,REJECT","DOMAIN-KEYWORD,adwords,REJECT","DOMAIN-KEYWORD,adservice,REJECT","DOMAIN-SUFFIX,appsflyer.com,REJECT","DOMAIN-SUFFIX,doubleclick.net,REJECT","DOMAIN-KEYWORD,umeng,REJECT","IP-CIDR,91.108.4.0/22,VPN Trinh Hg,no-resolve","IP-CIDR,91.108.8.0/21,VPN Trinh Hg,no-resolve","IP-CIDR,91.108.56.0/22,VPN Trinh Hg,no-resolve","IP-CIDR,149.154.160.0/20,VPN Trinh Hg,no-resolve","DOMAIN-SUFFIX,local,DIRECT","IP-CIDR,127.0.0.0/8,DIRECT","IP-CIDR,172.16.0.0/12,DIRECT","IP-CIDR,192.168.0.0/16,DIRECT","IP-CIDR,10.0.0.0/8,DIRECT","IP-CIDR,100.64.0.0/10,DIRECT","GEOIP,CN,DIRECT","MATCH,VPN Trinh Hg"];

function buildYaml(proxies, infoNames, isLiangxin) {
  const allProxies = [];
  for (const n of infoNames)
    allProxies.push(`    - { name: '${esc(n)}', type: vless, server: 127.0.0.1, port: 1, uuid: 00000000-0000-0000-0000-000000000000, udp: false }`);
  for (const p of proxies) allProxies.push(proxyToInline(p));
  const realNames = proxies.map(p  => `'${esc(p.name)}'`).join(", ");
  const allNames  = [...infoNames.map(n => `'${esc(n)}'`), ...proxies.map(p => `'${esc(p.name)}'`)].join(", ");
  const dnsBlock  = isLiangxin ? LIANGXIN_DNS_STR : DJJC_DNS_STR;
  const rules     = isLiangxin ? LIANGXIN_RULES : DJJC_RULES;
  const lines = [
    "mixed-port: 7890","allow-lan: false","bind-address: '*'",
    "mode: rule","log-level: info","external-controller: '127.0.0.1:9090'",
    "unified-delay: true","tcp-concurrent: true",
    dnsBlock,"proxies:",...allProxies,"proxy-groups:",
    `    - { name: 'VPN Trinh Hg', type: select, proxies: ['Auto Select', 'Fallback', ${allNames}] }`,
    `    - { name: 'Auto Select', type: url-test, proxies: [${realNames}], url: 'http://www.gstatic.com/generate_204', interval: 86400, tolerance: 50 }`,
    `    - { name: 'Fallback', type: fallback, proxies: [${realNames}], url: 'http://www.gstatic.com/generate_204', interval: 7200 }`,
    "rules:"
  ];
  for (const r of rules) lines.push(`    - '${r}'`);
  return lines.join("\n");
}
