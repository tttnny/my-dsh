# my-dsh

> [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) 插件合集 · Collection of DSH plugins

---

## 🔎 插件索引（发现页）

`plugins/` 下的插件汇总成一份 DSH 插件索引，可以在插件页的**发现**标签页里浏览和安装，不必逐个记包名。

1. 打开**插件** → **实验性插件** → 打开**自定义插件索引**。
2. 在**发现**里点**添加索引源**，填 `https://tttnny.github.io/my-dsh/index.json`。

索引由 `node tools/market-index.mjs` 从 npm registry 生成，发版后由 `.github/workflows/market.yml` 自动重建并部署到 GitHub Pages。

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
      <td><b>界面与主题</b><br>可选的 DSH原生 / 暖白 / 护眼绿配色与内置 Claude 字体、会话头部与样式增强，以及左侧边栏悬停预览与工作区运行标记；配置面板分为配色、字体、样式增强、聊天区域、界面顶部、全局界面、样式实时预览与侧边栏行为。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-theme</code></td>
    </tr>
    <tr>
      <td><b>🌐 思考过程翻译</b><br><i>第三方翻译接口</i></td>
      <td><a href="./plugins/dsh-cot-translation"><code>@lynn123411/dsh-cot-translation</code></a></td>
      <td><b>思考过程翻译</b><br>在「思考过程机器翻译」中接入第三方 OpenAI Chat 兼容接口（API Key 存于宿主凭据存储，支持连通性测试），并扩展翻译服务提供 openai-chat。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-cot-translation</code></td>
    </tr>
    <tr>
      <td><b>🎛️ 模型选择</b><br><i>输入框里模型选择器的形态</i></td>
      <td><a href="./plugins/dsh-model-submenu"><code>@lynn123411/dsh-model-submenu</code></a></td>
      <td><b>模型选择</b><br>在模型菜单打开「快捷切换模型」，从当前、最近使用和收藏中切换模型；可跨供应商搜索和收藏，切换时恢复该模型上次的推理等级。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-model-submenu</code></td>
    </tr>
    <tr>
      <td><b>⌨️ 输入辅助</b><br><i>输入框里的补全与改写</i></td>
      <td><a href="./plugins/dsh-enhance-prompt"><code>@lynn123411/dsh-enhance-prompt</code></a></td>
      <td><b>输入区增强</b><br>在输入区实时渲染 Markdown，直接看到标题、列表、粗体等富文本效果。按 Tab 采纳下一句建议；点模型选择器旁的六芒星可流式预览并替换增强后的草稿。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-enhance-prompt</code></td>
    </tr>
    <tr>
      <td rowspan="3"><b>🧠 Agent 工作流</b><br><i>面向模型与流程，随 profile 生效</i></td>
      <td><a href="./plugins/dsh-subagent-judge-dispatch"><code>@lynn123411/dsh-subagent-judge-dispatch</code></a></td>
      <td><b>子代理增强</b><br>派工时把任务文字交给一个判断模型，让它在你自己写的任务类型清单里挑一个编号，据此改写这个子代理使用的模型与思考强度。模型菜单里可直接切换关闭、判断任务类型、固定子代理模型三种；判断任务类型时可用「强制路由」开关决定是否覆盖主代理指定的模型。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-subagent-judge-dispatch</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-notify-user"><code>@lynn123411/dsh-notify-user</code></a></td>
      <td><b>主动汇报</b><br>让模型在一轮内汇报进度。久未汇报时按 PTC 和非 PTC 根工具调用分别催报，默认阈值 15 / 20；设置页有实时预览，可从模型菜单直达设置。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-notify-user</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-creator-run-code"><code>@lynn123411/dsh-creator-run-code</code></a></td>
      <td><b>创造模式 Run code</b><br>通过 <code>run_code</code> 调用创造模式工具，在对话中显示工作流进度。电脑操作沿用 DSH 内置设置与 CUA provider。适用于 DSH 0.3.0-rc.4。</td>
      <td>在插件页选择本地目录。发布后可用 <code>dsh plugin --profile web add @lynn123411/dsh-creator-run-code</code>。</td>
    </tr>
  </tbody>
</table>

---

## 📄 许可证

本仓库与 `plugins/` 各目录都不附带 `LICENSE` 文件：许可只由各包 `package.json` 的 `license` 字段声明（MIT）。
