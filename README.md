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
      <td><b>界面与主题</b><br>整合浅色暖白蓝黑配色与内置 Claude 字体、单行会话头部与 Markdown 正文增强（含第三方 OpenAI Chat 思考过程翻译），以及左侧边栏悬停预览与工作区运行标记；详情页按「外观 / 对话 / 侧边栏」滑块分页配置。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-theme</code></td>
    </tr>
    <tr>
      <td><b>🎛️ 模型选择</b><br><i>输入框里模型选择器的形态</i></td>
      <td><a href="./plugins/dsh-model-submenu"><code>@lynn123411/dsh-model-submenu</code></a></td>
      <td><b>模型选择</b><br>在输入框的模型菜单里选「快捷切换模型」访问收藏与最近使用，点「浏览全部模型」打开可搜索的目录。悬停看完整模型信息，切换时恢复各模型上次的推理等级。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-model-submenu</code></td>
    </tr>
    <tr>
      <td><b>⌨️ 输入辅助</b><br><i>输入框里的补全与改写</i></td>
      <td><a href="./plugins/dsh-enhance-prompt"><code>@lynn123411/dsh-enhance-prompt</code></a></td>
      <td><b>增强提示词与输入预测</b><br>回复结束后建议下一句，输入停顿后续写草稿（两项可分别关闭），Tab 采纳。点模型选择器左侧的 ✨ 打开流式预览，可停止、复制或替换草稿。配置在插件详情页。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-enhance-prompt</code></td>
    </tr>
    <tr>
      <td rowspan="4"><b>🧠 Agent 工作流</b><br><i>面向模型与流程，随 profile 生效</i></td>
      <td><a href="./plugins/dsh-agy-cache"><code>@lynn123411/dsh-agy-cache</code></a></td>
      <td><b>agy-tui 缓存优化</b><br>仅针对 Magpie 的 agy-tui 模型，为主请求与压缩注入稳定会话隔离头、让自动摘要命中现有热缓存并保持干净续跑、为定期报告生成紧凑摘要并增量续接、预判回合压力、合并连续工具截图、预览大段材料和工具输出并补齐可核实的零命中读数。原文按事件号回查。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-agy-cache</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-subagent-judge-dispatch"><code>@lynn123411/dsh-subagent-judge-dispatch</code></a></td>
      <td><b>判断式子代理指派</b><br>派工时把任务文字交给一个判断模型，让它在你自己写的任务类型清单里挑一个编号，据此改写这个子代理使用的模型与思考强度。模型菜单里可直接配置并看当前策略。</td>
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
