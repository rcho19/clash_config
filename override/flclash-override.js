// FlClash 脚本覆写
//
// FlClash 会在本脚本执行后再次写入端口、运行模式、IPv6、TUN 基础参数、
// GeoData URL、自动更新开关/间隔和 store-selected 等客户端设置。
// FlClash v0.9.6 / Concord。Geo 自动更新请在“资源 → Geo 选项”中设置。

// 自定义域名只填写纯域名，不要包含协议、路径或通配符。
const USER_DIRECT_DOMAINS = [];
const USER_PROXY_DOMAINS = [];

const SETTINGS = {
  // 仅监听本机，避免订阅携带 0.0.0.0:1053 时把 DNS 服务暴露到局域网。
  DNS_LISTEN: "127.0.0.1:1053",
  STRICT_BLOCK_QUIC: false,
  STRICT_BLOCK_STUN: true
};

// AI 与 MEDIA 只作为路由分类存在，不再保留同名策略组。
const REDUNDANT_GROUP_NAMES = new Set(["AI", "MEDIA"]);

const LEAK_CHECK_DOMAINS = [
  "browserleaks.com",
  "ipleak.net",
  "ipinfo.io",
  "ifconfig.me",
  "ifconfig.co",
  "ip.sb",
  "ip-api.com",
  "myip.com",
  "whoer.net",
  "whatismyipaddress.com",
  "cloudflare.com"
];

const GOOGLE_DOMAINS = [
  "antigravity.google",
  "google.com",
  "googleapis.com",
  "gstatic.com",
  "ggpht.com",
  "googleusercontent.com",
  "googlevideo.com"
];

const AI_DOMAINS = [
  "openai.com",
  "chatgpt.com",
  "oaistatic.com",
  "oaiusercontent.com",
  "auth0.com",
  "intercom.io",
  "intercomcdn.com",
  "anthropic.com",
  "claude.ai",
  "claudeusercontent.com",
  "gemini.google.com",
  "generativelanguage.googleapis.com",
  "aistudio.google.com",
  "ai.google.dev",
  "makersuite.google.com",
  "perplexity.ai",
  "x.ai",
  "grok.com",
  "huggingface.co",
  "hf.co",
  "hf.space",
  "replicate.com",
  "cohere.com",
  "mistral.ai",
  "openrouter.ai",
  "copilot.microsoft.com"
];

const MEDIA_DOMAINS = [
  "youtube.com",
  "youtu.be",
  "ytimg.com",
  "netflix.com",
  "nflxvideo.net",
  "disneyplus.com",
  "spotify.com"
];

const SOCIAL_DOMAINS = [
  "x.com",
  "twitter.com",
  "twimg.com",
  "t.co",
  "instagram.com",
  "cdninstagram.com",
  "threads.net",
  "facebook.com",
  "facebook.net",
  "fb.com",
  "fbcdn.net",
  "fbsbx.com",
  "messenger.com",
  "whatsapp.com",
  "whatsapp.net"
];

const OTHER_PROXY_DOMAINS = [
  "github.com",
  "githubusercontent.com",
  "githubassets.com",
  "gitlab.com",
  "reddit.com",
  "discord.com",
  "discordapp.com",
  "t.me"
];

const unique = (items = []) => [...new Set(items.filter(Boolean))];

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const omitKeys = (value = {}, keys = []) => {
  const result = { ...value };
  keys.forEach((key) => delete result[key]);
  return result;
};

const normalizeDomains = (domains = []) =>
  unique(
    domains
      .map((domain) => String(domain || "").trim().toLowerCase())
      .filter((domain) => domain && !domain.includes("://") && !domain.includes("/") && !domain.includes("*"))
      .map((domain) => domain.replace(/^\+\./, "").replace(/^\./, ""))
  );

const getProxyNames = (config) =>
  unique(
    (Array.isArray(config.proxies) ? config.proxies : [])
      .filter((proxy) => proxy && !["direct", "reject", "pass"].includes(String(proxy.type).toLowerCase()))
      .map((proxy) => proxy.name)
      .filter((name) => name && !["DIRECT", "REJECT", "REJECT-DROP", "PASS"].includes(name))
  );

const getProxyProviders = (config) =>
  isPlainObject(config["proxy-providers"]) ? config["proxy-providers"] : {};

const getProxyGroups = (config) =>
  (Array.isArray(config["proxy-groups"]) ? config["proxy-groups"] : []).filter(
    (group) => isPlainObject(group) && group.name
  );

const getGroupProxyNames = (group) =>
  unique(
    (Array.isArray(group && group.proxies) ? group.proxies : [])
      .map((name) => String(name || "").trim())
      .filter(Boolean)
  );

const getGroupProviderNames = (group) =>
  unique(
    (Array.isArray(group && group.use) ? group.use : [])
      .map((name) => String(name || "").trim())
      .filter(Boolean)
  );

const hasDynamicGroupSource = (group) =>
  getGroupProviderNames(group).length > 0 ||
  group["include-all"] === true ||
  group["include-all-proxies"] === true ||
  group["include-all-providers"] === true;

const hasUsableGroupSource = (group) =>
  getGroupProxyNames(group).length > 0 || hasDynamicGroupSource(group);

const isRedundantGroupName = (name) =>
  REDUNDANT_GROUP_NAMES.has(String(name || "").trim().toUpperCase());

// 删除旧版脚本或订阅遗留的 AI/MEDIA 组，并递归清理仅引用这些组的空壳组。
const removeRedundantGroups = (config) => {
  const hadProxyGroups = Array.isArray(config["proxy-groups"]);
  let groups = getProxyGroups(config);
  const removedNames = new Set(
    groups.filter((group) => isRedundantGroupName(group.name)).map((group) => group.name)
  );

  groups = groups.filter((group) => !removedNames.has(group.name));

  let changed = true;
  while (changed) {
    changed = false;
    const nextGroups = [];

    groups.forEach((group) => {
      const originalProxyNames = getGroupProxyNames(group);
      const proxyNames = originalProxyNames.filter((name) => !removedNames.has(name));
      const cleanedGroup = Array.isArray(group.proxies)
        ? { ...group, proxies: proxyNames }
        : group;

      if (
        originalProxyNames.length > 0 &&
        proxyNames.length === 0 &&
        !hasDynamicGroupSource(cleanedGroup)
      ) {
        removedNames.add(group.name);
        changed = true;
        return;
      }

      if (proxyNames.length !== originalProxyNames.length) changed = true;
      nextGroups.push(cleanedGroup);
    });

    groups = nextGroups;
  }

  if (hadProxyGroups || removedNames.size > 0) {
    config["proxy-groups"] = groups;
  }
};

// 出口由脚本统一决定，只继承拒绝规则，避免订阅按进程、端口或规则集绕过分流。
const getRejectRules = (config) =>
  (Array.isArray(config.rules) ? config.rules : []).filter(
    (rule) => typeof rule === "string" && !/^\s*(MATCH|FINAL|SUB-RULE)\s*,/i.test(rule) &&
      /,\s*REJECT(?:-DROP)?\s*(?:,\s*no-resolve\s*)?$/i.test(rule)
  );

const findAvailableGroupName = (config, baseName = "PROXY") => {
  const reservedNames = new Set([
    ...getProxyNames(config),
    ...Object.keys(getProxyProviders(config))
  ]);
  if (!reservedNames.has(baseName)) return baseName;
  const fallbackName = `FLCLASH-${baseName}`;
  let name = fallbackName;
  let index = 2;
  while (reservedNames.has(name)) name = `${fallbackName}-${index++}`;
  return name;
};

// 保留订阅节点的原始顺序，不根据节点名称、地区或协议猜测优先级。
const ensureProxyTarget = (config) => {
  const groups = getProxyGroups(config);
  const proxyNames = getProxyNames(config);
  const providerNames = Object.keys(getProxyProviders(config));
  if (!proxyNames.length && !providerNames.length) return null;

  const groupName = findAvailableGroupName(config);
  const existing = groups.find((group) => group.name === groupName);
  const group = existing || { name: groupName, type: "select" };
  // 只允许真实节点和 Provider，避免嵌套组、空组回退或旧选择指向 DIRECT。
  delete group["empty-fallback"];
  if (group["include-all"] === true || group["include-all-proxies"] === true) {
    group.proxies = proxyNames;
    if (group["include-all"] === true) group.use = providerNames;
    delete group["include-all"];
    delete group["include-all-proxies"];
  } else if (Array.isArray(group.proxies)) {
    group.proxies = getGroupProxyNames(group).filter((name) => proxyNames.includes(name));
  }
  if (Array.isArray(group.use)) {
    group.use = getGroupProviderNames(group).filter((name) => providerNames.includes(name));
  }
  if (!hasUsableGroupSource(group)) {
    if (proxyNames.length) group.proxies = proxyNames;
    if (providerNames.length) group.use = providerNames;
  }
  if (!existing) config["proxy-groups"] = [group, ...groups];
  return groupName;
};

// 显式 GLOBAL 只跟随实际代理出口，避免内置 GLOBAL 和旧选择状态显示为空。
const ensureGlobalTarget = (config, proxyTarget) => {
  const groups = getProxyGroups(config);
  const existingGlobal = groups.find((group) => group.name === "GLOBAL");
  const preservedGlobal = existingGlobal
    ? omitKeys(existingGlobal, [
        "type",
        "proxies",
        "use",
        "filter",
        "exclude-filter",
        "exclude-type",
        "include-all",
        "include-all-proxies",
        "include-all-providers",
        "strategy",
        "empty-fallback"
      ])
    : {};
  const globalGroup = {
    ...preservedGlobal,
    name: "GLOBAL",
    type: "select",
    proxies: [proxyTarget]
  };
  const groupsWithoutGlobal = groups.filter((group) => group.name !== "GLOBAL");
  const proxyIndex = groupsWithoutGlobal.findIndex((group) => group.name === proxyTarget);
  const insertIndex = proxyIndex >= 0 ? proxyIndex + 1 : 0;

  config["proxy-groups"] = [
    ...groupsWithoutGlobal.slice(0, insertIndex),
    globalGroup,
    ...groupsWithoutGlobal.slice(insertIndex)
  ];
};


const applyProfile = (config) => {
  const profile = isPlainObject(config.profile) ? config.profile : {};
  config.profile = {
    ...profile,
    "store-fake-ip": false
  };
  // store-selected 由 FlClash 自己维护，客户端会在脚本执行后强制设为 false。
};

const applyProxyDefaults = (config) => {
  const proxies = Array.isArray(config.proxies) ? config.proxies : [];

  proxies.forEach((proxy) => {
    if (!isPlainObject(proxy) || "client-fingerprint" in proxy) return;

    const type = String(proxy.type || "").toLowerCase();
    const alwaysUsesTls = type === "trojan" || type === "anytls";
    const optionallyUsesTls =
      (type === "vmess" || type === "vless") &&
      (proxy.tls === true || isPlainObject(proxy["reality-opts"]));

    if (alwaysUsesTls || optionallyUsesTls) {
      proxy["client-fingerprint"] = "chrome";
    }
  });

  delete config["global-client-fingerprint"];
  // Concord 遇到 override-expr 会停用整个 Provider。只移除旧脚本自己的表达式，
  // 不擅自跳过订阅方的安全或连接参数变换。
  const fingerprintDefault =
    '(select(has("client-fingerprint") == false and (.type == "trojan" or .type == "anytls" or ((.type == "vmess" or .type == "vless") and (.tls == true or (.["reality-opts"] | type) == "!!map")))) | .["client-fingerprint"]) = "chrome"';
  Object.values(getProxyProviders(config)).forEach((provider) => {
    const override = provider && provider.override;
    if (!isPlainObject(override) || !Array.isArray(override["override-expr"])) return;
    const remaining = override["override-expr"].filter((expr) => expr !== fingerprintDefault);
    if (remaining.length) override["override-expr"] = remaining;
    else delete override["override-expr"];
    if (!Object.keys(override).length) delete provider.override;
  });
};

const applySniffer = (config) => {
  const sniffer = isPlainObject(config.sniffer) ? config.sniffer : {};
  const sniff = isPlainObject(sniffer.sniff) ? sniffer.sniff : {};

  config.sniffer = {
    ...sniffer,
    enable: true,
    "force-dns-mapping": true,
    "parse-pure-ip": true,
    "override-destination": true,
    sniff: {
      ...sniff,
      HTTP: {
        ...(isPlainObject(sniff.HTTP) ? sniff.HTTP : {}),
        ports: [80, "8080-8880"],
        "override-destination": true
      },
      TLS: {
        ...(isPlainObject(sniff.TLS) ? sniff.TLS : {}),
        ports: [443, 8443]
      },
      QUIC: {
        ...(isPlainObject(sniff.QUIC) ? sniff.QUIC : {}),
        ports: [443, 8443]
      }
    }
  };
};

const applyTun = (config) => {
  const tun = isPlainObject(config.tun) ? config.tun : {};
  config.tun = {
    ...tun,
    "auto-detect-interface": true,
    "strict-route": true
  };

  // enable、auto-route、route-address 与 dns-hijack 最终由 FlClash 设置决定。
  // 不在这里声明 route-exclude-address，避免局域网地址直接绕过 TUN。
};

const applyDns = (config, proxyTarget, directDomains, proxyDomains) => {
  const chinaDns = [
    "https://dns.alidns.com/dns-query#DIRECT",
    "https://doh.pub/dns-query#DIRECT"
  ];
  const foreignDns = [
    `https://1.1.1.1/dns-query#${proxyTarget}`,
    `https://8.8.8.8/dns-query#${proxyTarget}`
  ];
  const existingDns = isPlainObject(config.dns) ? config.dns : {};
  const existingFakeIpFilter = Array.isArray(existingDns["fake-ip-filter"])
    ? existingDns["fake-ip-filter"].filter((item) => !/^\+?\.?(?:stun|turn)/i.test(String(item)))
    : [];
  // 与路由共享分类。未收录域名经代理解析，防止订阅中的通配策略改用直连。
  const nameserverPolicy = {};
  directDomains.forEach((domain) => {
    nameserverPolicy[`+.${domain}`] = chinaDns;
  });
  proxyDomains.forEach((domain) => {
    nameserverPolicy[`+.${domain}`] = foreignDns;
  });
  DIRECT_SITES.forEach((site) => {
    nameserverPolicy[`geosite:${site}`] = chinaDns;
  });
  PROXY_SITES.forEach((site) => {
    nameserverPolicy[`geosite:${site}`] = foreignDns;
  });

  const preservedDns = omitKeys(existingDns, [
    "nameserver",
    "fallback",
    "fallback-filter",
    "nameserver-policy",
    "default-nameserver",
    "proxy-server-nameserver",
    "direct-nameserver",
    "direct-nameserver-follow-policy",
    "fake-ip-filter",
    "rules",
    "listen"
  ]);

  config.dns = {
    ...preservedDns,
    enable: true,
    ipv6: false,
    "append-system": false,
    "prefer-h3": false,
    "use-hosts": true,
    "use-system-hosts": false,
    "respect-rules": true,
    listen: SETTINGS.DNS_LISTEN,
    "enhanced-mode": "fake-ip",
    "fake-ip-range": "198.18.0.1/16",
    "fake-ip-filter-mode": "blacklist",
    "fake-ip-filter": unique([
      "*.lan",
      "*.local",
      "localhost",
      "localhost.ptlogin2.qq.com",
      "time.*.com",
      "time.*.gov",
      "time.*.edu.cn",
      "time.*.apple.com",
      "time-ios.apple.com",
      "+.pool.ntp.org",
      "geosite:private",
      "geosite:category-ntp",
      "geosite:connectivity-check",
      ...existingFakeIpFilter
    ]),
    "default-nameserver": ["223.5.5.5", "119.29.29.29"],
    nameserver: foreignDns,
    "nameserver-policy": nameserverPolicy,
    "proxy-server-nameserver": [
      "https://doh.pub/dns-query#DIRECT",
      "https://dns.alidns.com/dns-query#DIRECT"
    ],
    "direct-nameserver": chinaDns,
    "direct-nameserver-follow-policy": false
  };

  config.hosts = {
    ...(isPlainObject(config.hosts) ? config.hosts : {}),
    "dns.alidns.com": ["223.5.5.5", "223.6.6.6"],
    "doh.pub": ["1.12.12.12", "120.53.53.53"]
  };
};

const buildNetworkBlockRules = () => [
  ...(SETTINGS.STRICT_BLOCK_QUIC
    ? ["AND,((NETWORK,UDP),(DST-PORT,443)),REJECT"]
    : []),
  ...(SETTINGS.STRICT_BLOCK_STUN
    ? [
        "AND,((NETWORK,UDP),(DST-PORT,3478)),REJECT",
        "AND,((NETWORK,UDP),(DST-PORT,5349)),REJECT",
        "AND,((NETWORK,UDP),(DST-PORT,19302)),REJECT"
      ]
    : [])
];

// 微软国内下载和搜索子域由 cn 优先识别，避免整个父域强制代理。
const DIRECT_SITES = ["private", "kugou", "category-game-platforms-download@cn", "cn"];
const PROXY_SITES = ["category-ai-!cn", "telegram", "google", "microsoft", "gfw", "geolocation-!cn"];

const applyRules = (config, proxyTarget, directDomains, proxyDomains) => {
  config.rules = unique([
    "GEOSITE,category-ads-all,REJECT",
    ...buildNetworkBlockRules(),
    ...directDomains.map((domain) => `DOMAIN-SUFFIX,${domain},DIRECT`),
    ...proxyDomains.map((domain) => `DOMAIN-SUFFIX,${domain},${proxyTarget}`),
    ...DIRECT_SITES.map((site) => `GEOSITE,${site},DIRECT`),
    "GEOIP,private,DIRECT,no-resolve",
    "DOMAIN-SUFFIX,local,DIRECT",
    "DOMAIN-SUFFIX,lan,DIRECT",
    "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
    "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
    "IP-CIDR,169.254.0.0/16,DIRECT,no-resolve",
    ...PROXY_SITES.map((site) => `GEOSITE,${site},${proxyTarget}`),
    ...getRejectRules(config),
    // Fake-IP 下未分类域名通常没有真实目标 IP，允许解析后再判断大陆归属。
    "GEOIP,CN,DIRECT",
    `MATCH,${proxyTarget}`
  ]);
};

function main(input) {
  const config = isPlainObject(input) ? input : {};
  removeRedundantGroups(config);
  const proxyTarget = ensureProxyTarget(config);

  // 仅有策略组时无法验证实际出口，不能把未知组当成代理节点。
  if (!proxyTarget) {
    if (getProxyGroups(config).length || (Array.isArray(config.proxies) && config.proxies.length)) {
      throw new Error("没有可用的代理节点或 Provider，请检查订阅");
    }
    return config;
  }

  ensureGlobalTarget(config, proxyTarget);

  const directDomains = normalizeDomains(USER_DIRECT_DOMAINS);
  const proxyDomains = normalizeDomains([
    ...USER_PROXY_DOMAINS,
    ...LEAK_CHECK_DOMAINS,
    ...GOOGLE_DOMAINS,
    ...AI_DOMAINS,
    ...MEDIA_DOMAINS,
    ...SOCIAL_DOMAINS,
    ...OTHER_PROXY_DOMAINS
  ]).filter((domain) => !directDomains.includes(domain));

  delete config["geodata-mode"];
  applyProfile(config);
  applyProxyDefaults(config);
  applySniffer(config);
  applyTun(config);
  applyDns(config, proxyTarget, directDomains, proxyDomains);
  applyRules(config, proxyTarget, directDomains, proxyDomains);

  return config;
}
