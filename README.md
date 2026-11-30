# Silk · 对话室

在网页里用文字和 2.5D 活体角色对话。回复语音由 Gemini 3.8 Live 生成，转写随语音显示，并实时驱动角色口型与表情。

## 本地运行

1. 确认已安装 Node.js 22 或更新版本。
2. 在项目根目录把 `.env.example` 复制为 `.env.local`，填入 Google AI Studio 的 Gemini API 密钥（或设置环境变量 `GEMINI_API_KEY`），修改后重新启动服务。
3. 双击 `启动 Silk.command`，或在项目目录运行 `npm install` 和 `npm run dev`。

密钥仅由本地服务读取，不要加 `VITE_` 前缀。生产构建可以用 `npm run build` 和 `npm run preview` 在本地查看。

## 使用

- 输入文字后按 Enter 发送（Shift + Enter 换行），语音生成完成后自动播放，可重播或停止。
- 「清空」中止当前请求或播放，并清除本页对话上下文。
- 画面支持 **360° 左右拖动旋转**、滚轮缩放、双击回正，以及「近景 / 全身」平滑运镜切换。
- 正面视角支持自动呼吸、微风飘动、自然眨眼、视线追随、情绪表情切换与实时语音口型同步。

- [Google AI Studio API 密钥](https://aistudio.google.com/apikey)
- [Gemini Live API 文档](https://ai.google.dev/gemini-api/docs/live-guide)

验证命令为 `npm test` 和 `npm run build`。

Three.js 与 Vite 保留各自许可证。
