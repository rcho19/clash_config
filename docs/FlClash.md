## 推荐的 FlClash 设置

适用于 Windows FlClash v0.9.6（Concord）和 3x-ui VLESS + REALITY 内联节点。使用 Provider 前请检查下方兼容性说明。

### 导入脚本

在订阅的覆写设置中选择“脚本”，使用以下地址：

```text
https://cdn.jsdelivr.net/gh/rcho19/clash_config@main/override/flclash-override.js
```

保存后重新应用订阅或重启内核。脚本会复用订阅原生 `PROXY`；缺少时才补建。`GLOBAL` 会固定跟随实际代理出口，旧版或订阅遗留的 `AI`、`MEDIA` 策略组会被删除，其域名仍统一走 `PROXY`。

该脚本适合需要兼容多节点或 `proxy-providers` 的动态场景，也可处理当前的单节点订阅；它不会硬编码美西节点名称。

### 客户端设置

FlClash 会在脚本执行后写入部分基础配置。全局和订阅级覆写都可能影响最终结果，请按以下建议核对生成的配置。

1. 模式：`rule`。
2. IPv6：关闭。
3. 允许局域网：关闭；确实需要向局域网共享代理端口时再开启。
4. TUN：开启。
5. Concord 使用内置 TUN 协议栈，忽略 `tun.stack`，无需选择 mixed、system 或 gVisor。
6. 网络 → 虚拟网卡 → DNS 劫持：无需专门添加，客户端默认写入 `dns-hijack: [any:53]`。若已添加，确认列表包含 `any:53` 即可保留；实际保存为空列表 `[]` 会覆盖默认值，不应把“添加后清空”当成启用劫持。
7. 网络 → 虚拟网卡 → 路由地址、排除路由地址：当前方案无需添加。客户端写入 `auto-route: true` 和 `auto-detect-interface: true`；排除路由地址未设置或为空列表时，没有额外指定绕过 TUN 的网段。确有绕过需求时再填写 CIDR；不要为了普通局域网访问直接添加整段私网地址，当前脚本已有私网直连规则。“绕过私有网络”保持关闭。
8. 进阶配置 → DNS：不添加覆写字段，让脚本管理 DNS。新版不再按旧说明寻找“覆写 DNS：关闭”总开关；全局和订阅级已选择的 DNS 字段会覆盖脚本对应结果，升级后应检查是否保留了旧选择。
9. 追加系统 DNS：关闭，否则最终 `nameserver` 会被加入 `system://`。
10. DNS 监听：应用脚本后应为 `127.0.0.1:1053`，不要使用 `0.0.0.0:1053`。
11. Windows：以管理员权限运行，或正确安装并启用 FlClash 服务模式。
12. 资源 → Geo 选项：开启自动更新，间隔设为 `24` 小时。这两个值由客户端在脚本执行后写入，不能依赖脚本开启。

脚本已设置 `strict-route: true`，无需额外添加“严格路由”覆写；若已添加，保持开启。添加列表字段后应检查实际条目，不能仅凭界面是否显示内容判断它是空列表还是采用了默认值。删除某个覆写项表示恢复该字段的默认或继承行为，与保留覆写项并清空列表不同。

### 分流顺序和酷狗排查

1. 先拦截广告和常见 STUN/TURN UDP 端口。自定义直连和代理域名、重点境外服务按脚本中的显式规则处理。自定义直连会优先于预置代理域名，严格分流时请保持该列表为空。
2. 私网、酷狗、大陆游戏下载和中国大陆域名直连。微软国内下载、搜索子域可能同时命中微软和大陆分类，大陆分类优先。境外服务及 `geolocation-!cn` 走代理。连通性检查、NTP 和群晖域名也按目的地分类。
3. 未分类域名允许通过代理 DoH 解析后再匹配 `GEOIP,CN,DIRECT`。大陆 IP 直连，其余走 `MATCH,PROXY`。未知国内域名的首次 DNS 可能经过代理，不能据此判断业务连接也走了代理。已知国内域名和代理服务器地址使用直连 DoH。脚本重建 DNS 策略，关闭 `append-system`。
4. 分类按域名优先、IP 兜底执行。共享 CDN、域名库误标、解析结果变化均可能影响判断。跨境服务的域名分类不保证与实际服务器机房所在地一致。

酷狗使用 `GEOSITE,kugou,DIRECT` 和对应 DNS 策略，保留 Fake-IP 映射。播放时在 FlClash 请求页按酷狗进程筛选，检查**新连接**的目标、命中规则与出口。主站、`kgimg.com`、`kugouaudio.com` 应直连，广告可被拒绝。境外第三方服务应走代理。若出现 `MATCH`，检查该域名或目标 IP 的归属和资源更新时间。不要为整个进程添加直连规则。

### Geo 资源

在资源页更新 GeoIP（MMDB 格式，本机为 `geoip.metadb`）和 `geosite.dat`。Concord 忽略 `geodata-mode` 与 `geox-url.geoip`。域名库需包含 `kugou`、`cn`、`geolocation-!cn` 等分类。资源缺失时先同步再应用脚本。

### 出口选择

- 脚本不写死节点名称，也不根据地区、协议或名称关键词猜测优先节点；多节点始终保留订阅原始顺序。
- 单节点保持 `select`，不额外启用 `generate_204` 健康检查，避免探测地址不可达时把唯一的美西节点错误判定为不可用。
- 多节点始终保留订阅原始顺序；只有 `proxy-providers` 时，新建的 `PROXY` 会通过 `use` 引用所有 provider。
- `GLOBAL` 固定使用 `PROXY`（名称冲突时使用自动生成的安全组名）；全局模式与规则模式共用同一实际出口。
- `AI`、`MEDIA` 不再作为策略组保留；AI、Google、YouTube、Netflix、Spotify 等域名覆盖仍直接指向统一代理出口。
- 若节点或 provider 已占用 `PROXY` 这个名称，脚本会使用 `FLCLASH-PROXY`，避免名称冲突。
- 对未显式设置指纹的 VMess/VLESS TLS、Trojan 和 AnyTLS 内联节点，脚本会补充节点级 `client-fingerprint: chrome`；订阅已有值保持不变。VLESS 的 `flow`、`servername`、`reality-opts` 等连接参数保持订阅原值。
- 脚本清理 `global-client-fingerprint`，不再注入 Provider 的 `override.override-expr`，并清理旧版脚本自己生成的那条表达式。Concord 会停用仍带有其他表达式的 Provider。请先将订阅方的变换迁移到节点生成端，避免丢失安全设置。
- `PROXY` 清除显式直连、嵌套组和空组回退。请使用可信的真实代理节点和 Provider。订阅的路由规则仅继承非兜底拒绝规则，其他出口指令（包括进程和规则集直连）均不继承。没有实际节点或 Provider 的策略组不能用作出口。

### 验证清单

应用脚本后可在 FlClash 的最终配置或运行日志中核对：

1. 境外 DNS 地址带有 `#PROXY`（或自动生成的安全组名），没有 `system://`。
2. `direct-nameserver-follow-policy` 为 `false`。
3. `dns.listen` 为 `127.0.0.1:1053`，不是 `0.0.0.0:1053`。
4. TUN 中 `enable`、`auto-route`、`strict-route` 和 `auto-detect-interface` 为 `true`，`dns-hijack` 包含 `any:53`；当前方案的 `route-exclude-address` 应未设置或为空列表。
5. 单节点时，`PROXY` 显示唯一节点，`GLOBAL` 显示 `PROXY`；策略组列表中没有 `AI`、`MEDIA`。
6. 最后两条为 `GEOIP,CN,DIRECT` 和 `MATCH,PROXY`（名称冲突时使用实际组名）。检查代理组内无直连选项。
7. 客户端最终配置中 `geo-auto-update` 为 `true`，`geo-update-interval` 为 `24`。
8. 当前 VLESS + REALITY 节点保留订阅的 `flow`、`servername` 和 `reality-opts`；缺少指纹时为 `client-fingerprint: chrome`。最终配置没有 `global-client-fingerprint`。

本地脚本回归验证命令：`node --test tests/flclash-override.test.js`。这些测试验证配置生成和参数保留，不代表 Windows 客户端实际连接或 DNS/WebRTC 泄漏测试已通过。

配置行为参考 [FlClash v0.9.6 发布说明](https://github.com/concord-net/FlClash/releases/tag/v0.9.6) 和 [Concord 兼容性说明](https://github.com/concord-net/concord/blob/main/docs/compatibility.md)。

脚本默认阻断常见 STUN/TURN UDP 端口，但不阻断 UDP 443/QUIC。若节点不支持 UDP、出现 HTTP/3 反复失败，可将脚本顶部 `STRICT_BLOCK_QUIC` 改为 `true` 后再测试。
