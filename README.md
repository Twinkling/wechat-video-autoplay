# WeChat Video Autoplay

一个无外部依赖的单文件 HTML 视频播放器示例，覆盖常见 PC、移动浏览器与
WebView 的静音、行内自动播放逻辑。

## 在线演示

https://twinkling.github.io/wechat-video-autoplay/

## 行为

- 首次加载时静音自动播放。
- 使用 `playsinline`、`webkit-playsinline` 和 X5 兼容属性保持行内播放。
- 自动播放被浏览器策略阻止时，显示“点击播放”降级入口。
- 用户明确点击后可以开启声音。
- 不主动请求全屏或画中画。
- 支持暂停、继续播放、播放结束后重播与资源错误提示。

未经用户手势的有声自动播放受浏览器安全策略限制，页面不会尝试绕过该限制。

## 本地运行

```bash
python3 -m http.server 4173
```

打开 http://127.0.0.1:4173。

## 验证

浏览器回归测试位于 `tests/video-autoplay.test.mjs`，使用 Node.js 内置测试运行器
与 Playwright。测试覆盖行内属性、文档流定位、静音自动播放、点击开声、结束重播
和移动端响应式布局。
