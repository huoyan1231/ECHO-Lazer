# ECHO-Lazer

把 **osu!lazer 的本地曲库**接入 **ECHO 播放器**的 GPUI 工坊插件。插件直接读取 lazer 的 `client.realm` 与哈希文件存储，把谱面音频作为 ECHO 的一个音乐来源，支持搜索、按艺人浏览、播放或加入队列。

## 功能

- 自动定位 lazer 数据目录（默认 `%APPDATA%\osu`，也读取 `storage.ini` 的 `FullPath`，可在插件设置中手动覆盖）
- 从 `client.realm` 建立曲目索引：标题、艺人、作者、时长、封面与音频哈希，缓存在 `lazer-index.json`，并在 `client.realm` 大小/修改时间变化时失效
- 通过本地只读 HTTP 服务（127.0.0.1 随机端口）流式提供音频与封面，支持 HTTP Range 请求
- 在 ECHO 音乐来源中注册 `osu!lazer`，支持搜索、按艺人文件夹浏览、播放全部
- GPUI 首页提供搜索框、分页、播放 / 加入队列按钮，以及设置抽屉（自定义数据目录、重新扫描）

## 目录结构

```text
ECHO-Lazer/
├── echo-lazer-library/              # 工坊插件包（ECHO 加载此目录）
│   ├── echo.workshop.json           # 工坊清单，入口 plugin.mjs
│   ├── package.json / package-lock.json
│   ├── plugin.mjs                   # 生命周期、来源注册、动作注册
│   ├── realm-index.mjs              # Realm 读取与索引缓存
│   ├── relay.mjs                    # 本地 HTTP 音频/封面转发
│   ├── ui.mjs                       # GPUI 页面构建
│   └── node_modules/                # realm 依赖，随插件打包
├── docs/
│   └── osu-windows-file-storage.md  # lazer/stable 存储结构分析
└── agent.md                         # 仓库协作与提交规则
```

## 环境要求

- Windows + osu!lazer 桌面版，曲库位于 `%APPDATA%\osu\`（或 `storage.ini` 指定的路径）
- ECHO 播放器及 GPUI 工坊 SDK（清单使用 `v1.32.0` 的 schema）
- Node.js ≥ 18（`realm@12` 的要求）；`node_modules` 已随插件打包，通常不需要重新安装

## 使用

1. 将 `echo-lazer-library/` 作为工坊插件在 ECHO 中加载 / 安装。
2. 打开插件的 `osu!lazer` 首页；首次进入会自动定位数据目录并建立索引，顶部显示“已索引 N 首”。
3. 若自动定位失败，点击右上角“设置”，在“lazer 数据目录”中填入包含 `client.realm` 的目录，点击“应用目录”，再点击“重新扫描”。扫描前建议先关闭 osu!lazer。
4. 使用搜索框按曲名或艺人过滤，通过“播放”/“加入队列”送入 ECHO 队列；也可以在 ECHO 的音乐来源中选择 `osu!lazer` 进行搜索和浏览。

## 工作原理

lazer 不再保留可读的 `Songs/` 目录树：所有资源按 SHA-256 内容寻址存放在 `files/<首字符>/<前两字符>/<完整哈希>`，逻辑文件名与哈希的映射保存在 `client.realm` 的 `RealmNamedFileUsage` 中。

插件扫描 `BeatmapSet` 及其 `Beatmaps`，解析出音频与背景图的哈希，生成 `lazer-index.json`。播放时，本地 HTTP 服务按哈希拼出磁盘路径并流式返回文件，因此不复制音频、也不修改 lazer 数据。完整存储结构分析见 `docs/osu-windows-file-storage.md`。

## 开发与验证

```powershell
node d:/git/ECHO-Lazer/echo-gpui-workshop-sdk-v1.32.0/sdk.mjs check echo-lazer-library
node d:/git/ECHO-Lazer/echo-gpui-workshop-sdk-v1.32.0/sdk.mjs preview echo-lazer-library
```

依赖确有变更时，在 `echo-lazer-library/` 下重新安装并提交 `node_modules` 与 `package-lock.json`：

```powershell
npm ci --omit=dev --no-bin-links
```

`node_modules` 中含若干以 `.` 开头的 npm/CI 配置文件；若工坊上传规则禁止隐藏文件，打包前需清理这些文件。

## 版本与提交

遵循 `agent.md`：用户可见的功能或清单变更需同步提升 `echo.workshop.json` 与 `package.json` 的 `version`；发布 tag 为 `v<version>`，仅在明确要求时创建。
