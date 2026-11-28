# AGENT 规则

## 仓库范围

本仓库位于 `d:/git/ECHO-Lazer/ECHO-Lazer`，包含：

- `echo-lazer-library/`：ECHO 播放器 GPUI 工坊插件，读取 osu!lazer 本地曲库并播放。
- `docs/`：相关分析文档。

## 提交规则

1. AI 完成任何代码或文档改动后，**自动执行 git commit**，无需每次单独请求。
2. 提交前必须运行 `git status --short` 核对变更范围，只 `git add` 本次相关文件。
3. 不要提交 `.codebuddy/`、临时文件、抓包文件、构建产物；除非本次确需更新并在总结中说明。
   `echo-lazer-library/node_modules/` 已被跟踪用于随插件打包，只有依赖确需变更时才更新它和 `package-lock.json`。
4. 禁止 `push`（包括 `--tags`）；禁止修改 git config；禁止破坏性操作（`hard reset`、`force push` 等）。
5. 若 tag 已存在，不要用 `-f` 覆盖，需在总结中说明。

## 版本规则

- 对用户可见的插件功能或清单变更，提交前同步提升 `echo-lazer-library/echo.workshop.json` 与 `echo-lazer-library/package.json` 的 `version`（补丁号 +1）。
- 纯文档、规则、测试或内部重构可不提升版本，但需在提交信息中说明。
- 发布 tag 名称一律为 `v<version>`（例如 `v0.1.1`），仅在用户明确要求时创建。

## 验证规则

- 改动插件后运行：
  `node d:/git/ECHO-Lazer/echo-gpui-workshop-sdk-v1.32.0/sdk.mjs check echo-lazer-library`
- 如涉及页面或交互，补跑：
  `node d:/git/ECHO-Lazer/echo-gpui-workshop-sdk-v1.32.0/sdk.mjs preview echo-lazer-library`
- 提交前确认没有新增 lint 错误。

## 沟通

- 提交信息与总结使用中文。
