# Local Asset Browser · 本地素材浏览器

一个不附带任何素材的离线浏览器。源码解压后，用 Chrome 或 Edge 打开 **index.html**，不必安装服务。

## 使用方法

1. 点「选择目录」递归浏览，或点「选择文件」选取单个或多个文件。每次导入替换上一次；点击「清空」或刷新即可释放。
2. 按名称或相对路径搜索，也可以选择「图片」「音频」「视频」「资源包」等分类。PNG、JPEG、GIF、WebP、WAV、MP3、OGG、MP4、WebM 等常规文件在选中之后才预览。
3. 点击受支持的 SGL 或 AO 包，查看目录。可分页或按从 1 开始的条目序号跳转；点击条目显示画面。多帧条目可以上一帧、下一帧或播放，也可切换像素模式。
4. 空槽、损坏、未知压缩/布局或超限条目会标记为不支持。不会执行网页、脚本或 SVG，也不尝试读取任何受保护内容。其他归档类型目前只列出。

SGL 仅支持当前验证过的普通明文图像记录，AO 仅支持当前验证过的三帧字组行程压缩记录，不代表支持所有版本。媒体播放还依赖浏览器支持。浏览器最多索引每次选择的前 20,000 个文件；常规文件单次预览上限 256 MiB，包目录和每帧也有单独的读取和像素上限。移动端不支持选择目录时可改选文件。

## Privacy and reproducibility

There is no telemetry, upload, server API, remote CDN, or persistent file store. A selected package is opened in a disposable browser worker; package entries are read on demand. Choose only files you are permitted to access. The repository includes independent software and documentation only, not any game archive, image, map, extraction, index, raw data, or vendor code.

Run `node build-archive-bundle.mjs` to rebuild the classic worker bundle without dependencies. The checked-in bundle allows opening the app directly via `file://`. For previewing remotely, use your own static hosting for the source files only (not a data server).

The MIT license applies to this project's source code only, not to any assets you choose to open.

