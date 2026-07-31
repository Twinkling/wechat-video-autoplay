# 文档流内视频自动播放 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 创建一个引用项目视频、在 PC 与移动端优先静音内联自动播放并具备手势降级的单文件 HTML 页面。

**Architecture:** 生产代码全部放在根目录 `index.html` 中，使用原生 `<video>` 属性提供第一层兼容，使用一个有界、事件驱动的 JavaScript 状态机处理策略阻止、开声、重播和媒体错误。测试使用 Node 内置测试运行器与 Playwright 启动本地静态服务器，从真实浏览器行为验证页面。

**Tech Stack:** HTML5、CSS、原生 JavaScript、Node.js `node:test`、Playwright、Python `http.server`

---

## 文件结构

- 创建 `index.html`：唯一生产页面，包含 HTML、CSS 和 JavaScript；相对引用 `big_buck_bunny.mp4`。
- 创建 `tests/video-autoplay.test.mjs`：浏览器级回归测试，不拆分或复制生产逻辑。
- 修改 `team-agent-ledger/2026-07-31.md`：只记录产物与验证证据。

当前目录不是 Git 仓库，因此计划中的每个验证点完成后记录证据，但不执行 commit。

### Task 1: 建立失败的跨端播放器契约测试

**Files:**
- Create: `tests/video-autoplay.test.mjs`
- Test: `tests/video-autoplay.test.mjs`

- [x] **Step 1: 编写会因缺少 `index.html` 而失败的浏览器测试**

测试文件应：

1. 使用 `spawn('python3', ['-m', 'http.server', '4173', '--bind', '127.0.0.1'])` 启动静态服务器。
2. 使用 `chromium.launch({ headless: true })` 打开页面。
3. 断言视频具有 `autoplay`、`muted`、`playsinline`、`webkit-playsinline`、
   `x5-playsinline`、`x5-video-player-type="h5-page"` 和
   `src="./big_buck_bunny.mp4"`。
4. 断言视频容器计算样式不是 `position: fixed`，源码不包含
   `requestFullscreen` 或 `webkitEnterFullscreen`。
5. 等待 `data-playback-state="playing-muted"`，断言 `muted === true`。
6. 点击“开启声音”，断言 `muted === false` 且状态为 `playing-audible`。
7. 设置 `currentTime = duration` 并派发 `ended`，断言出现“重新播放”。
8. 使用 `390×844` 视口断言视频宽度不超过容器和视口，顶部位置保持在文档流中。

- [x] **Step 2: 运行测试并确认 RED**

Run:

```bash
NODE_PATH=/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules \
/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node \
--test tests/video-autoplay.test.mjs
```

Expected: FAIL，原因是 `index.html` 返回 404 或播放器元素不存在。

### Task 2: 实现单文件页面并通过核心行为测试

**Files:**
- Create: `index.html`
- Test: `tests/video-autoplay.test.mjs`

- [x] **Step 1: 写入语义化页面与移动端内联属性**

根节点结构：

```html
<main class="page-shell">
  <article class="player-card">
    <div class="video-stage">
      <video id="video" autoplay muted playsinline webkit-playsinline
        x5-playsinline x5-video-player-type="h5-page"
        preload="auto" controls src="./big_buck_bunny.mp4">
      </video>
      <div id="actionLayer" class="action-layer" hidden>
        <button id="primaryAction" type="button"></button>
      </div>
    </div>
    <div class="status-bar">
      <p id="statusText" aria-live="polite">正在准备视频…</p>
      <button id="soundAction" type="button" hidden>开启声音</button>
    </div>
  </article>
</main>
```

CSS 要求：

- `player-card` 使用普通文档流和 `width: min(100%, 760px)`。
- `video-stage` 使用 `aspect-ratio: 16 / 9`，不得使用 `position: fixed`。
- 覆盖层只相对定位在 `video-stage` 内。
- 所有按钮最小触控尺寸为 44×44 CSS 像素。
- 在 `390px` 以下减少边距，不改变播放器定位方式。
- `prefers-reduced-motion: reduce` 时关闭过渡。

- [x] **Step 2: 实现最小播放状态机**

状态更新接口：

```js
function renderState(nextState, message = '') {
  state = nextState;
  playerCard.dataset.playbackState = nextState;
  // 根据 loading / playing-muted / blocked / playing-audible /
  // paused / ended / error 显示状态文本和对应按钮。
}
```

有界播放入口：

```js
async function attemptPlayback(source) {
  if (state === 'error' || video.ended || playPending) return;
  playPending = true;
  try {
    await video.play();
    renderState(video.muted ? 'playing-muted' : 'playing-audible');
  } catch (error) {
    if (error?.name === 'NotAllowedError') renderState('blocked');
    else renderState('error', '视频无法加载，请确认视频文件与页面位于同一目录。');
  } finally {
    playPending = false;
  }
}
```

事件规则：

- 初始化时显式设置 `video.defaultMuted = true`、`video.muted = true` 并播放。
- `loadeddata` 和 `canplay` 只在自动尝试次数未超过 3 次、视频仍暂停且未结束时重试。
- `pageshow` 或页面恢复可见时，仅在目标仍为播放且没有用户暂停时重试。
- `playing`、`pause`、`ended`、`error` 驱动对应 UI。
- “开启声音”在点击调用栈内先设置 `muted = false`，再调用 `play()`。
- “点击播放”和“重新播放”在点击调用栈内恢复静音并调用 `play()`。
- 不调用任何全屏或画中画 API。

- [x] **Step 3: 运行测试并确认 GREEN**

Run:

```bash
NODE_PATH=/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules \
/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node \
--test tests/video-autoplay.test.mjs
```

Expected: 所有测试 PASS，退出码为 0。

### Task 3: 验证视觉、响应式和错误降级

**Files:**
- Modify: `index.html`
- Test: `tests/video-autoplay.test.mjs`

- [x] **Step 1: 用真实浏览器生成桌面与移动端截图**

使用 Playwright 分别设置 `1280×900` 与 `390×844` 视口，等待
`playing-muted` 后截图到：

- `/tmp/wechat-video-autoplay-desktop.png`
- `/tmp/wechat-video-autoplay-mobile.png`

- [x] **Step 2: 检查截图**

确认视频卡片留在文档流中、没有铺满视口、没有横向溢出，状态按钮没有遮挡原生控制条。

- [x] **Step 3: 检查资源与 HTML**

Run:

```bash
curl -sSI http://127.0.0.1:4173/big_buck_bunny.mp4
```

Expected: `HTTP/1.0 200 OK`，`Content-Type: video/mp4`。

Run:

```bash
rg -n 'requestFullscreen|webkitEnterFullscreen|position:\\s*fixed' index.html
```

Expected: 无匹配。

- [x] **Step 4: 运行最终回归**

Run:

```bash
NODE_PATH=/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules \
/Users/huanxiong/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node \
--test tests/video-autoplay.test.mjs
```

Expected: 所有测试 PASS，退出码为 0，控制台无页面错误。

- [x] **Step 5: 更新任务台账**

记录 `index.html`、测试文件、截图路径、测试数量、资源响应和剩余的真机验证边界；不记录原始日志、密钥或无关内容。
