# 本地素材库 · Local Asset Browser

浏览你主动选择的本地文件，无需安装、不包含任何素材。下载 ZIP，解压后用 Chrome 或 Edge 打开 **index.html**。

## 使用方法

1. 顶部搜索框左边有「导入文件夹」「导入文件」。前者递归识别你选中的目录，后者支持一个或多个文件。新导入会替换上一批选择。
2. 左侧「资源包」按格式分组，可搜索包名。点击资源包，右侧显示包内素材；上方可切换全部、图片、动画、音频和视频。
3. 点击右侧缩略图打开预览，动画可以逐帧看或播放，音频可直接试听。上方可输入页码；连续浏览最多保留十批，之后可以继续到下一批。
4. SGL 支持已验证的明文图像版本，AO 支持已验证的明文三帧版本，PAK 可试听受支持的明文 PCM WAV。不是所有版本都能解包；空槽、超限、未知布局和受保护内容不会打开。ZIP 等其他包只列名。普通 PNG、JPEG、GIF、WebP、WAV、MP3、OGG、MP4、WebM 等是否可播放取决于浏览器。

## 隐私和构建

初始为空。文件使用浏览器 File API，本地专用线程按需读包，本项目无网络 API、遥测、上传或持久化文件目录。当前选择不超过 20,000 个文件，单个媒体预览上限 256 MiB，包内条目另外受索引、像素和大小限制。移动浏览器不支持目录选择时请用导入文件。

运行 `node build-archive-bundle.mjs` 可用原生 Node.js 重建专用线程脚本，不需安装依赖。发布的仓库只有独立源码、说明、许可证，不含游戏文件、资源目录、导出素材、截图或测试包。

## Quick start

Open **index.html** in Chrome or Edge. Import a folder or files, select an archive on the left, and browse previews on the right. Supported SGL and AO image records and PAK PCM WAV entries are decoded locally; unknown records are not rendered. No files are uploaded. MIT covers the browser source, not the files you open.

