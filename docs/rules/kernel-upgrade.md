# 内核升版（一次跟完）

先核对目标宿主，再跟 preset、插件和包声明，最后验收并按 CI 重跑。[工具索引](../../tools/README.md)列出仓库工具用法。

## 1. 认目标版本与上一版

核实旧运行版本和目标版本。各包的 `engines.dsh` 是兼容范围，抄本基线记在 patch 顶部的 `# from dsh`。涉及客户端时预先选定验收 Web 实例，保留当前会话时用隔离实例。

## 2. 看宿主这一版改了什么

按 `dsh-doc` 核对目标版迁移指南和实际用到的宿主契约。复核依赖宿主源码的 `test-host-parity.mjs` 和 `test-anchors.mjs` 时，将目标 `dsh-v<版本>` tag 的 `packages/` 导出到 `tmp/` 下独立目录，并把 `DSH_SOURCE` 和 `DSH_SOURCE_DIR` 指向该目录。直接用本机 checkout 会验到 HEAD。

## 3. 跟 preset

按[抄本基线](./presets.md#抄本基线)合并变更，核对 [UPSTREAM.md 登记的自定义内容](../../presets/plugin-upgrade-cordis/UPSTREAM.md#再抄官方-preset)，复查抄本和包级检查。版本号和 `engines.dsh` 留给下一步统一更新，提前改声明会让批量工具漏掉加位。

## 4. 跟 plugins，并一次改齐版本号与 `engines.dsh`

适配各包后运行 `node tools/dsh-baseline.mjs --write --bump patch`。整仓升版以 `node tools/dsh-baseline.mjs --check` 核对全部现役包。分阶段时写入和复查使用同一范围，记下延后的包。再跑 `node scripts/check/assert-ledger.mjs`，补齐手写版本引用，并运行改动包的 `pnpm check`。

## 5. 宿主与浏览器

运行 `npm run check` 和 `node tools/host-smoke.mjs`。涉及客户端时，按[开发副本](./dev-copy.md#生效时机)确认同一实例提供本次构建，再在浏览器逐包操作改动入口。接管型 slot 需确认由该插件实际渲染，以发现静默回退。记录操作结果，验收结束后停止隔离实例。

## 6. 提交前按 CI 重跑一次

升版涉及安装契约，提交前须运行 `npm run check:reproduce-ci`。用户下令发布后按[发布流程](./release.md#在-github-actions-里发)核对拟发布包名和版本。
