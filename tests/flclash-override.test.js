const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const overridePath = path.resolve(__dirname, "..", "override", "flclash-override.js");
const overrideSource = fs.readFileSync(overridePath, "utf8");

const createRunner = ({ directDomains = [], proxyDomains = [] } = {}) => {
  const source = overrideSource
    .replace(
      "const USER_DIRECT_DOMAINS = [];",
      `const USER_DIRECT_DOMAINS = ${JSON.stringify(directDomains)};`
    )
    .replace(
      "const USER_PROXY_DOMAINS = [];",
      `const USER_PROXY_DOMAINS = ${JSON.stringify(proxyDomains)};`
    );
  const context = vm.createContext({});
  vm.runInContext(`${source}\n;globalThis.__applyOverride = main;`, context, {
    filename: overridePath
  });

  return (config) => {
    const input = config === undefined ? undefined : structuredClone(config);
    const result = context.__applyOverride(input);
    return JSON.parse(JSON.stringify(result));
  };
};

const applyOverride = createRunner();

const assertSingleTargetGroup = (group, name, proxyName) => {
  assert.equal(group.name, name);
  assert.equal(group.type, "select");
  assert.deepEqual(group.proxies, [proxyName]);
};

test("多节点按订阅原始顺序构造 PROXY，不再按名称猜测优先级", () => {
  const result = applyOverride({
    proxies: [
      { name: "backup", type: "ss" },
      { name: "la9929-vless-reality", type: "vless", tls: true }
    ],
    tun: { enable: false, stack: "gvisor" }
  });

  assert.deepEqual(result["proxy-groups"][0], {
    name: "PROXY",
    type: "select",
    proxies: ["backup", "la9929-vless-reality"]
  });
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "PROXY");
  assert.equal(result.proxies[0]["client-fingerprint"], undefined);
  assert.equal(result.proxies[1]["client-fingerprint"], "chrome");
  assert.equal(result.tun.enable, false);
  assert.equal(result.tun.stack, "gvisor");
  assert.equal(result.tun["strict-route"], true);
  assert.equal(result.tun["auto-detect-interface"], true);
  assert.equal("route-exclude-address" in result.tun, false);
  assert.deepEqual(result.dns.nameserver, [
    "https://1.1.1.1/dns-query#PROXY",
    "https://8.8.8.8/dns-query#PROXY"
  ]);
  assert.equal(result.dns["fake-ip-filter"].includes("+.cn"), false);
  assert.equal(result.rules.at(-1), "MATCH,PROXY");
});

test("3x-ui 单节点无策略组时构造本地 DNS 安全出口", () => {
  const result = applyOverride({
    proxies: [{ name: "US-West-VLESS", type: "vless", tls: true }]
  });

  assert.deepEqual(result["proxy-groups"].slice(0, 2), [
    { name: "PROXY", type: "select", proxies: ["US-West-VLESS"] },
    { name: "GLOBAL", type: "select", proxies: ["PROXY"] }
  ]);
  assert.equal(result.dns.listen, "127.0.0.1:1053");
  assert.equal(result.dns.nameserver.every((server) => server.includes("#PROXY")), true);
  assert.equal(result.rules.at(-1), "MATCH,PROXY");
});

test("单节点 PROXY 与 GLOBAL 使用唯一候选，并保留展示元数据", () => {
  const groups = [
    { name: "PROXY", type: "select", proxies: ["LAX"], icon: "proxy.png" },
    { name: "GLOBAL", type: "select", proxies: ["PROXY", "DIRECT"], icon: "global.png" },
    { name: "custom", type: "fallback", proxies: ["LAX"], url: "https://example.com" }
  ];
  const result = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    "proxy-groups": groups
  });

  assert.equal(result["proxy-groups"].length, 3);
  assertSingleTargetGroup(result["proxy-groups"][0], "PROXY", "LAX");
  assert.equal(result["proxy-groups"][0].icon, "proxy.png");
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "PROXY");
  assert.equal(result["proxy-groups"][1].icon, "global.png");
  assert.deepEqual(result["proxy-groups"][2], groups[2]);
});

test("删除 AI/MEDIA 策略组并递归清理失效引用", () => {
  const result = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    "proxy-groups": [
      { name: "PROXY", type: "select", proxies: ["LAX"] },
      { name: "AI", type: "select", proxies: ["PROXY"] },
      { name: "Media", type: "select", proxies: ["PROXY"] },
      { name: "custom", type: "select", proxies: ["AI", "Media", "LAX"] },
      { name: "stale", type: "select", proxies: ["Media"] }
    ]
  });

  assert.deepEqual(
    result["proxy-groups"].map((group) => group.name),
    ["PROXY", "GLOBAL", "custom"]
  );
  assertSingleTargetGroup(result["proxy-groups"][0], "PROXY", "LAX");
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "PROXY");
  assertSingleTargetGroup(result["proxy-groups"][2], "custom", "LAX");
});

test("provider-only 配置通过 use 构造 PROXY", () => {
  const result = applyOverride({
    "proxy-providers": {
      primary: { type: "http", url: "https://example.com/sub" },
      backup: { type: "file", path: "./backup.yaml" }
    }
  });

  assert.deepEqual(result["proxy-groups"][0], {
    name: "PROXY",
    type: "select",
    use: ["primary", "backup"]
  });
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "PROXY");
  assert.equal(result.rules.at(-1), "MATCH,PROXY");
});

test("仅有直连组时拒绝构造出口", () => {
  assert.throws(() => applyOverride({
    "proxy-groups": [{ name: "main", type: "select", proxies: ["DIRECT"] }]
  }), /没有可用/);
});

test("PROXY 排除嵌套直连、直连别名和空组回退", () => {
  const result = applyOverride({
    proxies: [{ name: "node", type: "vless" }, { name: "local", type: "direct" }],
    "proxy-groups": [
      { name: "PROXY", type: "select", proxies: ["DIRECT", "local", "nested", "node"], "empty-fallback": "DIRECT" },
      { name: "nested", type: "select", proxies: ["DIRECT"] }
    ]
  });
  assertSingleTargetGroup(result["proxy-groups"][0], "PROXY", "node");
  assert.equal("empty-fallback" in result["proxy-groups"][0], false);
});

test("include-all 不重新引入直连节点，仍包含 Provider", () => {
  const result = applyOverride({
    proxies: [{ name: "node", type: "vless" }, { name: "local", type: "direct" }],
    "proxy-providers": { extra: { type: "file", path: "./extra.yaml" } },
    "proxy-groups": [{ name: "PROXY", type: "select", "include-all": true }]
  });
  assert.deepEqual(result["proxy-groups"][0], {
    name: "PROXY", type: "select", proxies: ["node"], use: ["extra"]
  });
  assert.deepEqual(applyOverride(result), result);
});

test("显式 GLOBAL 预留 PROXY 引用时补建同名组并固定跟随出口", () => {
  const globalGroup = { name: "GLOBAL", type: "select", proxies: ["PROXY", "DIRECT"] };
  const result = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    "proxy-groups": [globalGroup]
  });

  assert.equal(result["proxy-groups"][0].name, "PROXY");
  assertSingleTargetGroup(result["proxy-groups"][0], "PROXY", "LAX");
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "PROXY");
  assert.equal(result.rules.at(-1), "MATCH,PROXY");
});

test("PROXY 名称冲突时生成独立组名并同步 DNS 与规则", () => {
  const result = applyOverride({
    proxies: [{ name: "PROXY", type: "vless" }]
  });

  assert.equal(result["proxy-groups"][0].name, "FLCLASH-PROXY");
  assert.equal(result["proxy-groups"][0].type, "select");
  assert.deepEqual(result["proxy-groups"][0].proxies, ["PROXY"]);
  assertSingleTargetGroup(result["proxy-groups"][1], "GLOBAL", "FLCLASH-PROXY");
  assert.equal(result.dns.nameserver[0], "https://1.1.1.1/dns-query#FLCLASH-PROXY");
  assert.equal(result.rules.at(-1), "MATCH,FLCLASH-PROXY");
  assert.deepEqual(applyOverride(result), result);
});

test("无可用代理出口时保持原配置不动", () => {
  assert.deepEqual(applyOverride({}), {});
  assert.deepEqual(applyOverride(undefined), {});
});

test("DNS 配置移除旧上游、清理 system:// 并收紧监听", () => {
  const result = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    dns: {
      listen: "0.0.0.0:1053",
      "append-system": true,
      fallback: ["system://"],
      "fallback-filter": { geoip: true },
      rules: ["legacy"],
      "fake-ip-filter": ["+.custom.example", "+.stun.example"],
      "nameserver-policy": {
        "+.custom.example": ["https://custom.example/dns-query#DIRECT"],
        "+.google.com": ["system://"],
        "+.legacy.example": ["system://"]
      }
    }
  });

  assert.equal(result.dns.listen, "127.0.0.1:1053");
  assert.equal("fallback" in result.dns, false);
  assert.equal("fallback-filter" in result.dns, false);
  assert.equal("rules" in result.dns, false);
  assert.equal(result.dns["direct-nameserver-follow-policy"], false);
  assert.equal(result.dns["fake-ip-filter"].includes("+.custom.example"), true);
  assert.equal(result.dns["fake-ip-filter"].includes("+.stun.example"), false);
  assert.equal(result.dns["append-system"], false);
  assert.equal("+.custom.example" in result.dns["nameserver-policy"], false);
  assert.deepEqual(result.dns["nameserver-policy"]["+.google.com"], result.dns.nameserver);
  assert.equal("+.legacy.example" in result.dns["nameserver-policy"], false);
});

test("节点级 TLS 指纹保留显式值并清理已移除的全局字段", () => {
  const result = applyOverride({
    "global-client-fingerprint": "chrome",
    proxies: [
      { name: "VMess", type: "vmess", tls: true, "client-fingerprint": "firefox" },
      { name: "Trojan", type: "trojan" },
      { name: "Plain VLESS", type: "vless", tls: false },
      { name: "SS", type: "ss" }
    ]
  });

  assert.equal("global-client-fingerprint" in result, false);
  assert.equal(result.proxies[0]["client-fingerprint"], "firefox");
  assert.equal(result.proxies[1]["client-fingerprint"], "chrome");
  assert.equal(result.proxies[2]["client-fingerprint"], undefined);
  assert.equal(result.proxies[3]["client-fingerprint"], undefined);
});

test("不注入 Provider 表达式，订阅自有表达式保留原状", () => {
  const existingExpressions = ['.["client-fingerprint"] = "firefox"', '.name += "x"', '.name += "x"'];
  const result = applyOverride({
    "global-client-fingerprint": "chrome",
    "proxy-providers": {
      primary: {
        type: "http",
        url: "https://example.com/sub",
        override: { udp: true, "additional-prefix": "test-", "override-expr": existingExpressions }
      },
      backup: { type: "file", path: "./backup.yaml" }
    }
  });

  assert.equal("global-client-fingerprint" in result, false);
  const primary = result["proxy-providers"].primary;
  assert.equal(primary.url, "https://example.com/sub");
  assert.equal(primary.override.udp, true);
  assert.equal(primary.override["additional-prefix"], "test-");
  assert.deepEqual(primary.override["override-expr"], existingExpressions);
  assert.equal("override" in result["proxy-providers"].backup, false);
  assert.deepEqual(applyOverride(result), result);
});

test("迁移旧版脚本生成的 Provider 表达式，保留其他覆写", () => {
  const legacy = overrideSource.match(/const fingerprintDefault =\s*'([^']+)'/)[1];
  const result = applyOverride({
    "proxy-providers": {
      primary: { type: "file", override: { udp: true, "override-expr": [legacy] } },
      backup: { type: "file", override: { "override-expr": [legacy] } }
    }
  });
  assert.deepEqual(result["proxy-providers"].primary.override, { udp: true });
  assert.equal("override" in result["proxy-providers"].backup, false);
});

test("3x-ui VLESS REALITY 节点只补缺失指纹，完整保留连接参数", () => {
  const realityNode = {
    name: "fixture-vless-reality",
    type: "vless",
    tls: true,
    flow: "xtls-rprx-vision",
    servername: "example.com",
    udp: true,
    "reality-opts": {
      "public-key": "fixture-public-key",
      "short-id": "fixture-short-id",
      "support-x25519mlkem768": true
    }
  };
  const explicitNode = { ...realityNode, name: "fixture-explicit", "client-fingerprint": "firefox" };
  const result = applyOverride({ proxies: [realityNode, explicitNode] });

  assert.deepEqual(result.proxies, [
    { ...realityNode, "client-fingerprint": "chrome" },
    explicitNode
  ]);
  assert.equal("proxy-providers" in result, false);
  assert.equal("global-client-fingerprint" in result, false);
});

test("清理 geodata-mode，更新设置由客户端管理", () => {
  const config = { proxies: [{ name: "fixture", type: "vless", tls: true }], "geodata-mode": true };
  const result = applyOverride(config);
  assert.equal("geodata-mode" in result, false);
  assert.equal("geo-auto-update" in result, false);
  assert.equal("geo-update-interval" in result, false);
  assert.equal("geox-url" in result, false);

  const inherited = applyOverride({
    ...config,
    "geo-auto-update": false,
    "geo-update-interval": 72,
    "geox-url": { geoip: "https://example.com/geoip.dat" }
  });
  assert.equal(inherited["geo-auto-update"], false);
  assert.equal(inherited["geo-update-interval"], 72);
  assert.deepEqual(inherited["geox-url"], { geoip: "https://example.com/geoip.dat" });
});

test("酷狗按服务域名直连，不放行整个进程", () => {
  const { rules, dns } = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    rules: ["PROCESS-NAME,KuGou.exe,PROXY", "PROCESS-NAME,KGService.exe,DIRECT"]
  });
  assert.ok(rules.indexOf("GEOSITE,kugou,DIRECT") > rules.indexOf("GEOSITE,category-ads-all,REJECT"));
  assert.ok(rules.indexOf("GEOSITE,kugou,DIRECT") < rules.indexOf("GEOSITE,geolocation-!cn,PROXY"));
  assert.equal(rules.some((rule) => rule.includes("PROCESS-NAME")), false);
  assert.deepEqual(dns["nameserver-policy"]["geosite:kugou"], dns["direct-nameserver"]);
});

test("境外分类优先于 IP 兜底，未分类域名可解析后匹配大陆 IP", () => {
  const { rules, dns } = applyOverride({ proxies: [{ name: "LAX", type: "vless" }] });
  assert.deepEqual(rules.slice(-2), ["GEOIP,CN,DIRECT", "MATCH,PROXY"]);
  assert.equal(rules.includes("GEOIP,CN,DIRECT,no-resolve"), false);
  for (const site of ["google", "microsoft", "geolocation-!cn", "category-ai-!cn"]) {
    assert.ok(rules.includes("GEOSITE," + site + ",PROXY"));
    assert.deepEqual(dns["nameserver-policy"]["geosite:" + site], dns.nameserver);
  }
  assert.ok(rules.includes("GEOSITE,cn,DIRECT"));
  assert.deepEqual(dns["nameserver-policy"]["geosite:cn"], dns["direct-nameserver"]);
  assert.equal(rules.some((rule) => /msftconnecttest|connectivity-check|synology/.test(rule)), false);
  assert.ok(rules.includes("AND,((NETWORK,UDP),(DST-PORT,3478)),REJECT"));
  assert.equal(new Set(rules).size, rules.length);
});

test("微软大陆子域优先使用 CN 分类，保留 Copilot 显式代理", () => {
  const { rules, dns } = applyOverride({ proxies: [{ name: "LAX", type: "vless" }] });
  assert.ok(rules.indexOf("GEOSITE,cn,DIRECT") < rules.indexOf("GEOSITE,microsoft,PROXY"));
  assert.ok(rules.includes("DOMAIN-SUFFIX,copilot.microsoft.com,PROXY"));
  for (const parent of ["microsoft.com", "bing.com", "live.com"]) {
    assert.equal(rules.includes("DOMAIN-SUFFIX," + parent + ",PROXY"), false);
    assert.equal("+." + parent in dns["nameserver-policy"], false);
  }
});

test("订阅不能通过进程、规则集、域名或兜底改写出口，保留拒绝规则", () => {
  const bypass = [
    "RULE-SET,untrusted,DIRECT", "PROCESS-NAME,private-app,DIRECT",
    "DOMAIN-SUFFIX,google.com,DIRECT", "DOMAIN-SUFFIX,baidu.com,PROXY",
    "NETWORK,UDP,DIRECT", "MATCH,DIRECT"
  ];
  const result = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    rules: ["RULE-SET,ads,REJECT", ...bypass]
  });
  assert.ok(result.rules.includes("RULE-SET,ads,REJECT"));
  assert.ok(result.rules.includes("DOMAIN-SUFFIX,google.com,PROXY"));
  for (const rule of bypass) assert.equal(result.rules.includes(rule), false);
});

test("自定义直连子域优先于预置代理父域", () => {
  const run = createRunner({ directDomains: ["accounts.google.com"] });
  const result = run({ proxies: [{ name: "LAX", type: "vless" }] });
  const directIndex = result.rules.indexOf("DOMAIN-SUFFIX,accounts.google.com,DIRECT");
  const proxyIndex = result.rules.indexOf("DOMAIN-SUFFIX,google.com,PROXY");

  assert.ok(directIndex > -1);
  assert.ok(proxyIndex > -1);
  assert.ok(directIndex < proxyIndex);
});

test("重复执行结果稳定", () => {
  const once = applyOverride({
    proxies: [{ name: "LAX", type: "vless" }],
    rules: ["DOMAIN-SUFFIX,intranet.example,DIRECT"]
  });
  const twice = applyOverride(once);

  assert.deepEqual(twice, once);
});
