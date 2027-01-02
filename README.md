# my-dsh

> [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) 插件合集 · Collection of DSH plugins

---

## 🔎 插件索引（发现页）

`plugins/` 下的插件汇总成一份 DSH 插件索引，可以在插件页的**发现**标签页里浏览和安装，不必逐个记包名。

1. 打开**插件** → 顶部**发现**标签页，点**添加索引源**（已添加过其他索引源时，改点工具栏里显示当前索引名的按钮，在菜单底部选**管理索引源…**）。
2. 在「源地址」填入 `https://tttnny.github.io/my-dsh/index.json` 并点**添加**；之后在同一**发现**标签页浏览和安装，有多个索引源时用工具栏的当前索引名按钮切换。

索引由 `node tools/market-index.mjs` 从 npm registry 生成；相关文件推送到 `main` 时由 `.github/workflows/market.yml` 自动重建并部署到 GitHub Pages，正式发版后由 `.github/workflows/post-publish.yml` 传入已发布版本清单调用它重建。

---

## 🧩 插件（plugins/）

<table>
  <thead>
    <tr>
      <th>类型</th>
      <th>插件</th>
      <th>说明</th>
      <th>安装</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>🎨 界面与主题</b><br><i>配色、字体、对话与侧边栏</i></td>
      <td><a href="./plugins/dsh-theme"><code>@lynn123411/dsh-theme</code></a></td>
      <td><b>界面与主题</b><br>可选的 DSH原生 / 暖白 / 护眼绿配色与内置 Claude 字体、会话头部与样式增强，以及左侧边栏悬停预览、工作区运行标记与折叠侧栏运行徽标；配置面板分为外观、聊天与文件样式、界面与侧边栏行为、样式预览四组，共 7 个布尔开关。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-theme</code></td>
    </tr>
    <tr>
      <td><b>🎛️ 模型选择</b><br><i>输入框里模型选择器的形态</i></td>
      <td><a href="./plugins/dsh-model-submenu"><code>@lynn123411/dsh-model-submenu</code></a></td>
      <td><b>模型选择</b><br>在模型菜单点击「模型」打开快捷切换，从当前、最近使用和收藏中切换；可浏览全部、跨供应商搜索和收藏，切换时恢复该模型上次使用的推理等级。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-model-submenu</code></td>
    </tr>
    <tr>
      <td><b>⌨️ 输入辅助</b><br><i>输入框里的补全与改写</i></td>
      <td><a href="./plugins/dsh-enhance-prompt"><code>@lynn123411/dsh-enhance-prompt</code></a></td>
      <td><b>输入区增强</b><br>按 Tab 采纳下一句建议；点模型选择器旁的六芒星可流式预览并替换增强后的草稿。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-enhance-prompt</code></td>
    </tr>
    <tr>
      <td rowspan="2"><b>🧠 Agent 工作流</b><br><i>面向模型与流程，随 profile 生效</i></td>
      <td><a href="./plugins/dsh-subagent-modes"><code>@lynn123411/dsh-subagent-modes</code></a></td>
      <td><b>子代理模式</b><br>派工时可按判断模型或固定模型改写子代理的模型与思考强度，也可把 PStack 工作流设为新会话默认或按会话开启：随包技能、角色席位路由、只读沙箱与 pstack 委派工具。模型菜单里可直接切换关闭、按任务类型指派、固定子代理模型、PStack 四种；PStack 只在开启的会话生效，不改变 DSH 的 agent preset，PTC 与标准模式（非 PTC）都可按会话开启，未开启的会话保持该 preset 的原生工具调用方式。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-subagent-modes</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-notify-user"><code>@lynn123411/dsh-notify-user</code></a></td>
      <td><b>主动汇报</b><br>让模型在一轮内汇报进度。久未汇报时按 PTC 和非 PTC 根工具调用分别催报，默认阈值 15 / 20；设置页有实时预览，可从模型菜单直达设置。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-notify-user</code></td>
    </tr>
  </tbody>
</table>

---

## 📄 许可证

本仓库根目录与 `plugins/` 各包根目录都不附带 `LICENSE` 文件：许可只由各插件包 `package.json` 的 `license` 字段声明（MIT）。第三方字体许可另见 `plugins/dsh-theme/docs/THIRD_PARTY_NOTICES.md` 与字体目录下的许可文本。
