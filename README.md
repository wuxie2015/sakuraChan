# Silk · 对话室

在网页里用文字和 3D 角色 Silk 对话。也可打开 2D 立绘版。回复语音由 Gemini 3.8 Live 生成，转写随语音显示。

## 本地运行

1. 确认已安装 Node.js 22 或更新版本。
2. 在 Silk 项目根目录把 `.env.example` 复制为 `.env.local`，填入 Google AI Studio 的 Gemini API 密钥。也可以从启动终端设置 `GEMINI_API_KEY`。修改后重新启动服务。
3. 双击 `启动 Silk.command`，或者在项目目录运行 `npm install` 和 `npm run dev`。使用启动器时请保留终端窗口。

密钥仅由本地服务读取。不要加 `VITE_` 前缀。页面默认访问本机 HTTP 服务，请使用终端打印的地址。生产构建可以用 `npm run build` 和 `npm run preview` 在本地查看，预览服务器也挂载同源对话接口。仅静态托管构建文件时，需要另行提供该服务端接口。

## 使用

- 输入文字后发送，Enter 发送，Shift + Enter 换行。中文输入法选词时 Enter 继续用于确认选词。
- 语音生成完成后自动播放。每条回复可以重播或停止。
- 「清空」中止当前请求或播放，并清除本页的对话上下文。刷新页面也会清除上下文。
- 2D 版使用参考图风格的半身立绘。点击「转身」播放一圈，「跑步」循环播放，可以随时停止或还原。
- 点击「模拟来电」播放本地铃声，再点「接听」。接通后继续用文字输入，Gemini 语音播放时切换到持电话说话的表情。点击「挂断」返回立绘。
- 首页 3D 版支持拖动旋转、滚轮或双指缩放。通过「查看 2D 版」打开立绘版，切换页面时会重新开始对话。

接口使用 Gemini Live 的文字输入、原生语音输出与音频转写。服务从 PCM 音频块组装 WAV，并随回复一次返回。每轮将最近至多六轮文字上下文发送到 Google，默认不写入磁盘。

- [Google AI Studio API 密钥](https://aistudio.google.com/apikey)
- [Gemini Live API 文档](https://ai.google.dev/gemini-api/docs/live-guide)

验证命令为 `npm test` 和 `npm run build`。

## 模型资源与来源

原模型：[MissQing · 调月莉音 / Rio_Uniform_Free](https://booth.pm/en/items/6727723)。本地角色使用该免费版本的部分网格。

本项目仅在本机使用。原模型页面写明禁止模型再分发及商业使用；模型及提取的数据没有被本项目代码的许可覆盖，因此 `.local-assets/` 与 `public/models/` 均已排除出 Git，也没有发布到外部服务器。

本地资源：

- `.local-assets/Rio_Uniform_Free_v1.0.pmx.gz`：源模型。
- `.local-assets/stockings.json`：来自[原实验站](https://fabric-tear.vercel.app/)的布料网格数据。
- `public/models/stockings.json`、`shoes.json`、`hands.json`、`head.json`：3D 版的本地运行数据。
- `public/character/silk-cel-portrait.png`：依据用户提供的参考图制作的透明半身立绘，由 2D 版加载。
- `public/character/actions/`：2D 转身、跑步和接听动画的透明 WebP 帧。

资源已准备好。若修改了本地源模型，可以运行 `npm run prepare:models` 重新提取。仅复制代码而未带上上述本地模型时，需要先按原作者条件取得模型资源。

Three.js 与 Vite 保留各自许可证。

## 面部审查

见 [docs/head-review.md](docs/head-review.md)。浏览器截图保存在 `artifacts/`。

## 动态预览

启动开发服务器后，在本地地址后加 `?review=motion`。页面循环播放 360° 原地转身、裙摆急停和头发急停三个镜头。裙摆和头发分别用带阻尼的网格变形表现回摆，腰线及发根固定。成片见 [silk-motion-test.mp4](artifacts/silk-motion-test.mp4)。

## 视觉基准

开发服务器的 `?review=benchmark` 提供固定的全身三视图、正脸、斜侧脸和双手镜头。切换镜头后，可保存当前画布的 PNG。自动对照可直接访问 `?review=turnaround`、`?review=face`、`?review=faceAngle`、`?review=hand`、`?review=leftHand` 或 `?review=palm`，等待加载提示消失后截图。全身使用 1260 × 760 视口，局部使用 700 × 660，浏览器设备像素比设为 1，审模画布内部以 2 倍像素比渲染。保留相同浏览器与渲染后端。
