# my-dsh

> [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) 插件 / preset 合集 · Collection of DSH plugins & presets

---

## 🔎 插件索引（发现页）

`plugins/` 与 `presets/` 同时发布成一份 DSH 插件索引，可以在插件页的**发现**标签页里浏览和安装，不必逐个记包名。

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
      <td rowspan="2"><b>🎨 界面增强</b><br><i>对话正文与左侧边栏</i></td>
      <td><a href="./plugins/dsh-native-plus"><code>@lynn123411/dsh-native-plus</code></a></td>
      <td><b>对话界面增强</b><br>把对话 / 轨迹 / 统计移到头部右侧，更多操作回到模式标签旁，并整理 Markdown 正文的标题、引用、表格与卡片。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-native-plus</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-sidebar-plus"><code>@lynn123411/dsh-sidebar-plus</code></a></td>
      <td><b>左侧边栏增强</b><br>悬停预览左侧边栏，点击图钉固定，并在工作区行尾标记正在运行的会话。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-sidebar-plus</code></td>
    </tr>
    <tr>
      <td><b>🔤 字体</b><br><i>对话与界面的字体分工</i></td>
      <td><a href="./plugins/dsh-claude-fonts"><code>@lynn123411/dsh-claude-fonts</code></a></td>
      <td><b>Claude 字体</b><br>随包携带 Anthropic Serif / Sans / Mono 与 Noto Serif SC / Noto Sans SC 中文补字：对话回复与大标题用衬线体，界面控件与输入用无衬线体，代码用等宽体。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-claude-fonts</code></td>
    </tr>
    <tr>
      <td><b>🎛️ 模型选择</b><br><i>输入框里模型选择器的形态</i></td>
      <td><a href="./plugins/dsh-model-submenu"><code>@lynn123411/dsh-model-submenu</code></a></td>
      <td><b>模型选择</b><br>在输入框的模型菜单里快捷切换收藏，点右侧箭头打开可搜索的完整模型目录，切换时恢复各模型上次使用的推理等级。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-model-submenu</code></td>
    </tr>
    <tr>
      <td><b>⌨️ 输入补全</b><br><i>输入框里的幽灵建议</i></td>
      <td><a href="./plugins/dsh-composer-predictions"><code>@lynn123411/dsh-composer-predictions</code></a></td>
      <td><b>输入预测</b><br>回复结束后在空输入框里建议下一句，输入停顿后续写草稿，Tab 采纳、Alt+↓ 换候选，只补全不发送；开关按浏览器生效，模型与停顿时间存在 profile 里。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-composer-predictions</code></td>
    </tr>
    <tr>
      <td rowspan="3"><b>🧠 Agent 工作流</b><br><i>面向模型与流程，随 profile 生效</i></td>
      <td><a href="./plugins/dsh-matt-plus"><code>@lynn123411/dsh-matt-plus</code></a></td>
      <td><b>Matt Plus</b><br>把 grilling 轮的问题作为一张可交互表单投在对话流轮次尾部，投出即结束本轮，作答由用户导入输入框后自行发送；随包提供 grilling、implement-spec、code-review、retro 四个技能的 DSH 适配版，插件页可分别关掉工具与 grilling 技能覆盖。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-matt-plus</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-subagent-judge-dispatch"><code>@lynn123411/dsh-subagent-judge-dispatch</code></a></td>
      <td><b>判断式子代理指派</b><br>派工时把任务文字交给一个判断模型，让它在你自己写的任务类型清单里挑一个编号，据此改写这个子代理使用的模型与思考强度。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-subagent-judge-dispatch</code></td>
    </tr>
    <tr>
      <td><a href="./plugins/dsh-notify-user"><code>@lynn123411/dsh-notify-user</code></a></td>
      <td><b>主动汇报</b><br>给模型一条不结束本轮就能向用户汇报进度的通道；连续多次工具调用没汇报时，插件会催它发一条。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-notify-user</code></td>
    </tr>
    <tr>
      <td><b>🖥️ 桌面操作</b><br><i>读写本机 app 的界面</i></td>
      <td><a href="./plugins/dsh-kimi-cu"><code>@lynn123411/dsh-kimi-cu</code></a></td>
      <td><b>KimiCU 桌面操作</b><br>接上本机 KimiCU（macOS / Windows），让模型看见并操作已打开的应用窗口；插件页检测安装状态并给出对应平台的安装命令。</td>
      <td><code>dsh plugin --profile web add @lynn123411/dsh-kimi-cu</code></td>
    </tr>
  </tbody>
</table>

---

## 🎨 Agent Presets（presets/）

| preset | 说明 | 安装 |
| --- | --- | --- |
| [plugin-upgrade-cordis](./presets/plugin-upgrade-cordis) | **插件升级创造模式**：官方创造模式逐字保留，并入 12 个插件工程技能。 | `dsh plugin --profile web add @lynn123411/dsh-preset-plugin-upgrade-cordis` |

> `presets/` 下的 preset 都是可安装的 **bundle 包**（npm 名 `@lynn123411/dsh-preset-<id>`），安装命令与插件同一条：它把包写进 profile 的 `dependencies`、并把包名登记进 `dsh.profile.bundles`。装完直接在新建会话界面选择对应模式，不必重启。改过 preset 的 patch 之后要触发一次重新组合（在插件页里开关任一插件，或改存 profile 的 `cordis.patch.yml`）才会换上新声明；没有 `hmr` 的 profile 仍要重启。开发副本把包名换成仓库内路径：`dsh plugin --profile web add ./presets/<id>`（在仓库根执行，会记成 `link:`）。

---

## 📄 许可证

本仓库与 `plugins/` 各目录都不附带 `LICENSE` 文件：许可只由各包 `package.json` 的 `license` 字段声明（MIT）。
