# osu! Windows 文件存储结构分析（铺面与音频）

> **分析范围**：以 `d:/git/ECHO-Lazer/osu` 中的 osu!lazer 源码为依据（依赖 `ppy.osu.Framework 2026.1124.0`）。
> “osu Windows 版”实际涉及两套客户端：旧版 **osu!stable** 和当前 **osu!lazer** Windows 桌面版。本文分别说明两者的磁盘布局，并重点覆盖铺面与音频。
> **证据边界**：stable 客户端自身源码不在本仓库，stable 目录形态由 lazer 的迁移/导入代码和测试夹具反推；`Storage`、`DesktopStorage`、`AudioTrack` 等框架实现来自外部 NuGet 包，仓库内只有调用链。

## 0. 结论速览

- **stable**：谱面以普通文件夹存放，`Songs/<艺人 - 曲名 (作者)>/` 下同时放 `.osu`、音频、背景、**自定义打击音**；文件名可读，元数据以 `.osu` 文本为准。
- **lazer**：不再保留可读目录树。导入后所有文件（`.osu`、mp3、图片、视频、`.osb`、皮肤、回放）按 **SHA-256 内容寻址** 存入 `files/<首字符>/<前两字符>/<完整哈希>`，**无扩展名**；逻辑文件名与哈希的映射保存在 `client.realm` 里。
- **音频**：`.osu` 的 `AudioFilename` 只是“逻辑文件名”，经 Realm 映射为哈希路径后流式读取；**不会在播放时复制到临时目录**。波形运行时生成，不落盘。选曲界面的预览音频是 `https://b.ppy.sh/preview/{setId}.mp3` 在线流，不是本地文件。
- **去重**：相同内容（例如同一首 mp3 被多个难度引用）只存一份；迁移 stable 曲库时可优先使用硬链接避免复制。

---

## 1. lazer 的数据根目录

Windows 上游戏名决定默认数据目录名：Release 为 `osu`，Debug 为 `osu-development`（`osu.Desktop/Program.cs:23-27`）。框架创建的默认 `Storage` 在 `OsuGameBase.cs:653` 被包装为 `OsuStorage`；用户可在 `storage.ini` 中指定自定义路径（`osu.Game/IO/OsuStorage.cs:22-27,65-66,89-92`，配置类 `Configuration/StorageConfigManager.cs:9-11`）。

典型目录树：

```text
%APPDATA%\osu\                       # Debug: %APPDATA%\osu-development
├── client.realm                     # 主数据库：谱面/成绩/皮肤/文件索引（OsuGameBase.cs:92）
├── files\                           # 所有资源的实际字节（RealmFileStore.cs:33）
│   └── a\ab\ab12...<64位SHA256>     # 无扩展名，见 §3
├── cache\                           # 框架缓存；存储迁移时跳过（OsuStorage.cs:33-36）
├── exports\                         # 用户导出的 .osz / .olz（OsuStorage.cs:72）
├── logs\                            # 框架日志
└── storage.ini                      # 自定义存储路径配置
```

存储迁移时 `cache/`、`framework.ini`、`storage.ini` 以及 `.note/.lock/.management`（Realm 管道文件）会被忽略：`osu.Game/IO/OsuStorage.cs:33-55`。

---

## 2. osu!stable（Windows 旧版）的布局

### 2.1 安装目录与 Songs 定位

lazer 按以下顺序探测 stable 安装（`osu.Desktop/OsuGameDesktop.cs:64-98`）：

1. Windows 注册表中 `osustable.File.osz` / `osu!` 的 `shell\open\command`，从命令行引号内路径反推安装根目录（`:70-86`、`:100-105`）；
2. `%LOCALAPPDATA%\osu!`（`:89-91`）；
3. `%USERPROFILE%\.osu`（`:93-95`）。

判据是存在 `Songs/` 目录或 `osu!.cfg`（`:66`）。曲库目录默认名为 `Songs`，但会被 `osu!.<用户名>.cfg` 中的 `BeatmapDirectory=` 覆盖（必须是绝对路径）：`osu.Game/IO/StableStorage.cs:19,35,37-68`。

### 2.2 目录形态

```text
<stable 安装目录>\
├── osu!.exe
├── osu!.<用户名>.cfg               # 可能包含 BeatmapDirectory=<绝对曲库路径>
├── Songs\
│   └── <Artist - Title (Creator)>\
│       ├── <Artist - Title (Creator)>.osu   # 每个难度一个文本谱面文件
│       ├── audio.mp3                        # [General] AudioFilename 指向它
│       ├── bg.jpg                           # [General] BackgroundFilename
│       ├── normal-hitnormal.wav             # 自定义打击音（可选）
│       └── <storyboard>.osb                 # 故事板（可选）
├── Skins\                           # 皮肤及皮肤音效
├── Data\r\*.osr                     # 回放
├── collection.db                    # 收藏夹
├── osu!.db / scores.db              # 旧版二进制索引；lazer 不读取
└── ...
```

`.osu` 是纯文本，关键字段在 `[General]` 段：仓库中的真实样本 `osu.Game.Tests/Resources/kiai-time-from-the-start-stable.osu:1-12` 即为 `osu file format v14` + `AudioFilename: audio.mp3` + `PreviewTime: -1`。

**目录名不承载元数据**：lazer 导入时不会解析 `<Artist - Title (Creator)>`，而是逐行解析 `.osu` 内容（`Beatmaps/Formats/LegacyDecoder.cs:40-72,172-183`；元数据段见 `LegacyBeatmapDecoder.cs:351-377`）。`LegacyBeatmapImporter.cs:20-44` 遍历 `Songs/` 的每个子目录，凡含 `*.osu` 即作为一个谱面集导入；不含则递归子目录——这是 stable 谱面的特有嵌套行为（源码注释指向 ppy/osu#18615）。

### 2.3 其他 legacy 数据的处理

| 文件 | lazer 是否读取 | 依据 |
| --- | --- | --- |
| `Songs/**/*.osu` + 同目录资源 | 是 | `Database/LegacyBeatmapImporter.cs:16-18,20-44` |
| `collection.db` | 是 | `Database/LegacyCollectionImporter.cs:24`；迁移成功后重命名为 `collection.db.migrated`（`Database/RealmAccess.cs:990-998`） |
| `Data/r/*.osr` | 是 | `Database/LegacyScoreImporter.cs:15,17-25` |
| `Skins/` | 是 | `Database/LegacySkinImporter.cs:10` |
| `osu!.db`、`scores.db` | **否**（全仓库无引用） | 分数通过逐个 `.osr` 导入，而非二进制库 |

反向导出回 stable 格式的逻辑在 `Database/LegacyBeatmapExporter.cs`、`LegacyScoreExporter.cs`、`LegacySkinExporter.cs` 中。

---

## 3. lazer 的铺面存储

### 3.1 内容寻址文件层

所有资源文件走同一个 `RealmFileStore`（`osu.Game/Database/RealmFileStore.cs:21-35`）：

- 落盘位置：`files/` 子存储（`:33`），由 `StorageBackedResourceStore` 读取（`:34`）。
- 写盘前计算 `ComputeSHA2Hash()`，哈希相同的文件不重复写（`:44-59`）；已存在时仍重算哈希校验（`:78-89`）。
- 磁盘相对路径公式：`Path.Combine(Hash.Remove(1), Hash.Remove(2), Hash)`（`osu.Game/Extensions/ModelExtensions.cs:23`），即 `files/a/ab/<完整SHA256>`，**文件名无扩展名**。
- stable 迁移可走硬链接：`PreferHardLinks` + `HardLinkHelper.TryCreateHardLink`（`:61-76`）。
- 引用计数归零时从磁盘与 Realm 中一起删除（`:91-121`）。

### 3.2 逻辑文件名 → 哈希的映射

```text
BeatmapSetInfo.Files[]  (BeatmapSetInfo.cs:45)
  └── RealmNamedFileUsage           (Models/RealmNamedFileUsage.cs:12-17)
        ├── Filename = "audio.mp3"   # 原始逻辑文件名
        └── File -> RealmFile        (Models/RealmFile.cs:10-17)
              └── Hash = SHA256      # 主键、磁盘文件名

BeatmapSetInfo.GetPathForFile("audio.mp3")   (BeatmapSetInfoExtensions.cs:23,32-33)
  → 大小写不敏感查 Filename → File.GetStoragePath() → "a/ab/<SHA256>"
```

这个映射也解释了为什么在 `files/` 下看不到 `Artist - Title - Difficulty.osu` 或 `audio.mp3`：可读文件名只存在于 Realm 的 `RealmNamedFileUsage.Filename` 字段中。

### 3.3 导入管线

```text
.osz / .olz / 目录 / 单文件
  → ImportTask.GetReader() 选择 ZipArchiveReader / DirectoryArchiveReader / ...
       (Database/ImportTask.cs:47-72)
  → 逐个归档文件做路径安全检查，SHA256 后写入 files/
       (Database/RealmArchiveModelImporter.cs:373-380)
  → 解码 .osu，抽取选曲所需字段进 Realm
       (Beatmaps/BeatmapImporter.cs:366-457)
```

要点：

- 处理的扩展名为 `.osz`、`.olz`，其中只有 `.osu` 参与集合哈希（`Beatmaps/BeatmapImporter.cs:31-35`）。
- 归档文件全部入库，包括音频、背景、视频、`.osb`、打击音；文件名会被标准化并检查路径穿越（`RealmArchiveModelImporter.cs:373-380,519-539`）。
- **原始 `.osz` 不保留**：`ShouldDeleteArchive` 对 `.osz/.olz` 返回 true，导入成功后删除源文件（`BeatmapImporter.cs:165`，`ImportTask.cs:77-81`）。
- 导出时重新打包：`.osz`（stable 兼容）与 `.olz`（lazer 原生，UTF-8），写到 `exports/`（`IO/OsuStorage.cs:72`；`Database/LegacyExporter.cs:49-53`；`Database/LegacyArchiveExporter.cs`）。

**进 Realm 与留在文件里的分界**（`BeatmapImporter.cs:410-447`）：

| 进 `client.realm` | 留在 `files/` 中（按哈希存原文件） |
| --- | --- |
| `BeatmapMetadata`：Title、Artist、Author、Source、Tags、`PreviewTime`、`AudioFile`、`BackgroundFile` | `.osu` 全文：`[HitObjects]`、`[TimingPoints]`、故事板段落等 |
| `BeatmapDifficulty`：HP/CS/OD/AR、SliderMultiplier、SliderTickRate | mp3 / ogg / wav、背景图、视频、`.osb`、自定义打击音 |
| `BeatmapInfo`：`Hash`、难度名、OnlineID、MD5、物件数量 | 其他随包资源，原样保留、去重 |

`BeatmapInfo` 的类注释明确它只保存“选曲过滤所需或与客户端存储相关的信息”（`Beatmaps/BeatmapInfo.cs:20-26`）。

临时目录不是常规存储：外部编辑会把文件按 `Filename` 还原到 `%TEMP%/<model.Hash>`（`RealmArchiveModelImporter.cs:202-243`）；Realm 管道文件放在 `%TEMP%/lazer`（`Database/RealmAccess.cs:813-826`）。

---

## 4. lazer 的音频存储与读取

### 4.1 谱面 BGM 的完整链路

```text
.osu: [General] AudioFilename: audio.mp3
  ↓ LegacyBeatmapDecoder.cs:252-254（ToStandardisedPath 标准化）
BeatmapMetadata.AudioFile = "audio.mp3"        (Beatmaps/BeatmapMetadata.cs:28-29,61)
  ↓ BeatmapSetInfo.GetPathForFile(...)          (大小写不敏感)
"files/a/ab/<SHA256>"                           (RealmNamedFileUsage → RealmFile.Hash)
  ↓ resources.Tracks.Get(fileStorePath)         (WorkingBeatmapCache.cs:225-245)
ITrackStore ← audioManager.GetTrackStore(userResources)   (BeatmapManager.cs:76-78)
  ← StorageBackedResourceStore(files/)                    (RealmFileStore.cs:33-34)
```

- 播放是**直接从哈希文件流读取**，仓库内没有播放前复制到临时目录的代码；唯一写盘发生在导入期（`RealmFileStore.cs:44-76`）。
- 同一谱面集内多个难度引用同一音频时，靠内容哈希天然共享一份文件；运行时还会用 `AudioEquals()` 比较音频文件哈希，跨难度复用同一个 `Track` 实例（`WorkingBeatmap.cs:148-154`；`BeatmapInfo.cs:166-184`）。
- **缺失音频回退**：`AudioFile` 为空或 `virtual` 特殊文件名时返回 null（`WorkingBeatmapCache.cs:227-231,36-38`），找不到哈希文件时记录错误（`WorkingBeatmapCache.cs:238-241`），最终由 `GetVirtualTrack(1000)` 生成静音轨（`WorkingBeatmap.cs:112-120,173-180`）。
- **波形图**：从同一音频流即时构造 `new Waveform(trackData)`（`WorkingBeatmapCache.cs:253-273`），源码中不存在 `.waveform` 落盘文件。
- **预览音频例外**：选曲列表的试听直接取在线 `https://b.ppy.sh/preview/{OnlineID}.mp3`（`Audio/PreviewTrackManager.cs:114`）；`PreviewTime` 只用于本地播放的循环起点（`WorkingBeatmap.cs:123-126`）。

### 4.2 打击音 / 自定义 sample

- 支持的音频扩展名：`.mp3`、`.ogg`、`.wav`（`Utils/SupportedExtensions.cs:9`）。
- 查找名优先级（`Audio/HitSampleInfo.cs:89-99`）：
  1. `Gameplay/{Bank}-{Name}{Suffix}`
  2. `Gameplay/{Bank}-{Name}`
  3. `Gameplay/{Name}`
- `.osu` hitobject 中的自定义文件名会生成 `FileHitSampleInfo`，优先用原始文件名/去扩展名文件名查找（`Rulesets/Objects/Legacy/ConvertHitObjectParser.cs:556,639-646,685-700`）。
- 谱面内置打击音仅在 `UseBeatmapSamples` 为真时启用（`Skinning/LegacyBeatmapSkin.cs:22,92-98`）；皮肤查找失败会回退到裸文件名，并遵循 stable 的后缀规则（`Skinning/LegacySkin.cs:696-753`）。
- 扩展名搜索顺序保持 stable 的 **wav → mp3 → ogg**（`Skinning/Skin.cs:182-202` 的注释与 `AddExtension("ogg")`）。
- 谱面内置 sample 与 BGM 同属一个 `BeatmapSetInfo.Files`，同样经 `GetPathForFile()` 定位到哈希文件；皮肤文件则用小写文件名映射到哈希路径（`Skinning/RealmBackedResourceStore.cs:58-75`）。

---

## 5. stable 与 lazer 对照

| 维度 | osu!stable（Windows） | osu!lazer（Windows） |
| --- | --- | --- |
| 数据根 | 安装目录 + `Songs/`、`Skins/`、`Data/`，可在 cfg 中改曲库路径 | `%APPDATA%\osu\`（或 `storage.ini` 指定路径） |
| 谱面组织 | `Songs/<Artist - Title (Creator)>/` 下多个 `.osu` + 资源同目录 | 所有资源按 SHA256 平铺到 `files/<h>/<hh>/<hash>`；谱面集由 Realm 表达 |
| 音频文件 | 可读文件名，如 `audio.mp3`，与 `.osu` 同目录 | 磁盘上无扩展名、按内容哈希命名；`AudioFilename` 只是 Realm 中的逻辑键 |
| 元数据 | `.osu` 文本 + `osu!.db` 索引 | `client.realm`（`BeatmapInfo/Metadata/Difficulty`）+ `.osu` 原文 |
| 去重/复制 | 按目录复制 | SHA256 去重，迁移时可用硬链接 |
| 导入后原包 | 用户自行保留 `.osz` | `.osz/.olz` 导入成功即删除；可重新导出到 `exports/` |
| 波形 | 由客户端生成/缓存 | 运行时从音频流生成，不落盘 |
| 预览音频 | 本地/在线 | 固定在线 `b.ppy.sh/preview/{id}.mp3` |
| 打击音查找 | 文件同目录 / `Skins/` | 逻辑名映射 + wav→mp3→ogg，谱面与皮肤两套回退链 |

---

## 6. lazer 代码在 osu 仓库中的位置（供后续版本追踪）

**分析基线**：仓库根目录 `d:/git/ECHO-Lazer/osu`，分支 `master`，提交 `0e4ca6cdad460a404ed09081e701c5075f766e31`（`0e4ca6c`，2026-11-27）；`ppy.osu.Framework 2026.1124.0`（`osu.Game/osu.Game.csproj:41`）。
**重要**：本文所有行号只对上述提交有效。osu 更新后请优先按“稳定搜索锚点”列查找类/方法/常量，不要依赖行号。

### 6.1 仓库分层速查

```text
d:/git/ECHO-Lazer/osu/                  # 本文所有相对路径均以此目录为根
├── osu.Desktop/                        # Windows 桌面入口：游戏名、stable 安装探测、更新器
├── osu.Game/                           # 跨平台核心：绝大多数存储/谱面/音频逻辑都在这里
│   ├── OsuGameBase.cs                  # Storage 包装、client.realm 实例化
│   ├── IO/                             # OsuStorage / StableStorage / 归档读取器
│   ├── Database/                       # RealmFileStore、导入/导出、stable 迁移
│   ├── Models/                         # RealmFile / RealmNamedFileUsage 等文件映射模型
│   ├── Beatmaps/                       # BeatmapSetInfo/BeatmapInfo、BeatmapManager、WorkingBeatmap(Cache)
│   │   └── Formats/                    # .osu 文本解码/编码
│   ├── Audio/                          # 音轨、sample 信息、预览音
│   ├── Skinning/                       # 皮肤文件与音效查找链
│   ├── Rulesets/Objects/Legacy/        # hitobject 中的自定义 sample 文件名解析
│   ├── Configuration/                  # storage.ini 配置
│   └── Utils/SupportedExtensions.cs    # 音频/图片/视频扩展名白名单
├── osu.Game.Tests/                     # 目录结构与导入行为的测试、真实 .osu 样本
├── osu.Game.Rulesets.*/                # 各模式规则集（音频/谱面存储逻辑一般不在这些项目里）
└── osu.Game/osu.Game.csproj            # 外部依赖版本（ppy.osu.Framework 等）
```

`Storage`、`DesktopStorage`、`AudioTrack`、`ITrackStore`、`StorageBackedResourceStore` 的实现来自外部包 `ppy.osu.Framework`（当前 `2026.1124.0`），**不在本仓库**；需要时另查 `ppy/osu-framework` 对应版本。

### 6.2 主题 → 路径 → 稳定搜索锚点

| 分析主题 | 相对路径（仓库根起） | 稳定搜索锚点（更新后按此搜索） | 关注点 |
| --- | --- | --- | --- |
| Windows 数据根命名 | `osu.Desktop/Program.cs` | `base_game_name`、`GetSuitableDesktopHost` | 游戏名变化会改变默认目录 |
| Storage 包装 / 自定义路径 / 导出目录 | `osu.Game/OsuGameBase.cs`、`osu.Game/IO/OsuStorage.cs`、`osu.Game/Configuration/StorageConfigManager.cs` | `CreateStorage`、`OsuStorage`、`CustomStoragePath`、`StorageConfig.FullPath`、`GetExportStorage`、`IgnoreDirectories` | 默认目录、可迁移项、新增缓存目录 |
| 主数据库 | `osu.Game/OsuGameBase.cs`、`osu.Game/Database/RealmAccess.cs` | `CLIENT_DATABASE_FILENAME`、`class RealmAccess`、`getConfiguration`、`FallbackPipePath` | `client.realm` 文件名及迁移 |
| stable 安装探测 | `osu.Desktop/OsuGameDesktop.cs` | `GetStorageForStableInstall`、`getStableInstallPath`、`osustable.File.osz`、`LocalApplicationData` | 注册表与目录回退顺序 |
| stable 曲库路径 | `osu.Game/IO/StableStorage.cs` | `STABLE_DEFAULT_SONGS_PATH`、`GetSongStorage`、`BeatmapDirectory` | 自定义 Songs 位置 |
| stable 谱面目录扫描 | `osu.Game/Database/LegacyBeatmapImporter.cs`、`osu.Game.Tests/Database/LegacyBeatmapImporterTest.cs` | `GetStableImportPaths`、`TestSongsSubdirectories` | 嵌套目录特例 |
| 哈希文件层 | `osu.Game/Database/RealmFileStore.cs`、`osu.Game/Extensions/ModelExtensions.cs` | `class RealmFileStore`、`ComputeSHA2Hash`、`GetStoragePath`、`TryCreateHardLink`、`Cleanup` | `files/<h>/<hh>/<hash>`、去重、清理 |
| 逻辑名 → 哈希映射 | `osu.Game/Models/RealmFile.cs`、`osu.Game/Models/RealmNamedFileUsage.cs`、`osu.Game/Beatmaps/BeatmapSetInfo.cs`、`osu.Game/Beatmaps/BeatmapSetInfoExtensions.cs` | `class RealmFile`、`class RealmNamedFileUsage`、`IList<RealmNamedFileUsage> Files`、`GetPathForFile`、`GetFile`、`OrdinalIgnoreCase` | 大小写规则、映射结构 |
| 谱面导入管线 | `osu.Game/Database/ImportTask.cs`、`osu.Game/Database/RealmArchiveModelImporter.cs`、`osu.Game/Beatmaps/BeatmapImporter.cs` | `GetReader`、`ShouldDeleteArchive`、`HandledExtensions`、`HashableFileTypes`、`new RealmNamedFileUsage`、`Populate` | 是否保留原包、哪些字段进 Realm |
| `.osu` 格式解码/编码 | `osu.Game/Beatmaps/Formats/LegacyDecoder.cs`、`LegacyBeatmapDecoder.cs`、`LegacyBeatmapEncoder.cs` | `AudioFilename`、`PreviewTime`、`handleGeneral`、`handleMetadata`、`Section.HitObjects` | 音频/背景文件名与元数据字段 |
| BGM 读取与回退 | `osu.Game/Beatmaps/BeatmapManager.cs`、`WorkingBeatmapCache.cs`、`WorkingBeatmap.cs` | `GetTrackStore`、`GetBeatmapTrack`、`GetWaveform`、`virtual_track_filename`、`GetVirtualTrack`、`TryTransferTrack`、`AudioEquals` | 流式播放、缺音回退、跨难度复用 |
| 选曲预览音 | `osu.Game/Audio/PreviewTrackManager.cs` | `b.ppy.sh/preview`、`GetTrack()` | 是否仍走在线 mp3 |
| 打击音 / 皮肤查找 | `osu.Game/Audio/HitSampleInfo.cs`、`osu.Game/Skinning/Skin.cs`、`LegacySkin.cs`、`LegacyBeatmapSkin.cs`、`RealmBackedResourceStore.cs` | `LookupNames`、`AddExtension(@"ogg")`、`getLegacyLookupNames`、`UseCustomSampleBanks`、`initialiseFileCache` | wav→mp3→ogg、谱面/皮肤回退链 |
| 自定义 sample 文件名 | `osu.Game/Rulesets/Objects/Legacy/ConvertHitObjectParser.cs` | `FileHitSampleInfo`、`customSampleBank`、`LookupNames` | `normal-hitnormal2.wav` 一类命名 |
| 导出格式与目录 | `osu.Game/IO/OsuStorage.cs`、`osu.Game/Database/LegacyExporter.cs`、`LegacyArchiveExporter.cs`、`BeatmapExporter.cs` | `GetExportStorage`、`ExportStorage`、`*.osz`、`*.olz` | 导出位置与编码 |
| legacy 数据迁移 | `osu.Game/Database/LegacyCollectionImporter.cs`、`LegacyScoreImporter.cs`、`LegacySkinImporter.cs`、`RealmAccess.cs` | `collection.db.migrated`、`Path.Combine("Data", "r")`、`"Skins"`、`case 21` | 迁移范围/重命名 |
| 扩展名白名单 | `osu.Game/Utils/SupportedExtensions.cs` | `AUDIO_EXTENSIONS`、`ALL_EXTENSIONS` | 新音频格式是否会被识别 |
| 测试与真实样本 | `osu.Game.Tests/Database/LegacyBeatmapImporterTest.cs`、`osu.Game.Tests/Database/FileStoreTests.cs`、`osu.Game.Tests/Resources/kiai-time-from-the-start-stable.osu` | `TestSongsSubdirectories`、`GetStoragePath`、`AudioFilename: audio.mp3` | 目录/文件形态佐证 |

### 6.3 osu 更新后的复查步骤

1. 记录新基线：`git -C d:/git/ECHO-Lazer/osu rev-parse HEAD`，与上文的 `0e4ca6c...` 对比；必要时 `git -C d:/git/ECHO-Lazer/osu log 0e4ca6c..HEAD -- <上述路径>` 查看相关改动。
2. 先看 `osu.Game/osu.Game.csproj` 中 `ppy.osu.Framework` 的版本；若变化，`Storage`、`AudioTrack`、`ITrackStore` 的行为需到 `ppy/osu-framework` 对应版本重新核对，本仓库只能看到调用方式。
3. 按 6.2 的锚点搜索并 diff 这些核心文件：`OsuGameBase.cs`、`OsuStorage.cs`、`RealmFileStore.cs`、`BeatmapSetInfoExtensions.cs`、`BeatmapImporter.cs`、`WorkingBeatmapCache.cs`、`Skin.cs`。
4. 若 `GetStoragePath()`、`GetPathForFile()`、`AudioFilename` 解析或 `LookupNames` 规则发生变化，同步更新本文第 1、3、4 节的目录树与链路图。
5. 若出现新目录/新文件类型，检查 `OsuStorage.IgnoreDirectories/IgnoreFiles/IgnoreSuffixes` 与 `SupportedExtensions`；若出现新的 Realm 文件模型，检查 `RealmFile`/`RealmNamedFileUsage` 的替代实现。
6. 复查完成后更新本节开头的基线提交、日期和框架版本，并刷新正文中的行号引用。

## 7. 注意事项

- `%APPDATA%\osu` 这一默认路径由外部 `ppy.osu.Framework` 的 `DesktopStorage` 决定；本仓库只能确认游戏名与包装入口，不能从本仓库直接读到框架内的路径拼接代码。
- stable 部分是基于迁移代码与测试夹具的反推（如 `osu.Game.Tests/Database/LegacyBeatmapImporterTest.cs:26-73` 构造了 `Songs/<目录>/...` 结构），不代表所有 stable 历史版本的实现细节。
- 本仓库中未发现 `osu!.db` / `scores.db` 的解析逻辑；若需要读取这两类二进制索引，必须另找 stable 源码或其它项目。
