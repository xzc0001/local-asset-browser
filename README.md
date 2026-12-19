# Local Asset Browser · 本地素材浏览器

A standalone browser for files you choose locally. Starts empty, has no asset dependency, no network API and no third-party dependencies. Nothing is copied, uploaded, stored persistently, or required to use the source.

## 使用方法

1. 下载并解压源码，直接用 Chrome 或 Edge 打开 **index.html**。也可以用自己的本地静态站点打开。
2. 点 **选择目录** 递归列出其中的文件，或点 **选择文件** 手动选一个或多个文件。每次导入替换上次导入。
3. 按名称或相对路径搜索，或选择素材分类。标准图片、音频和视频点击后才预览，支持情况取决于浏览器。
4. 资源包分类按扩展名识别 .sgl、.ao、.pak、.zip、.tar。这里只列文件，不验证包内容、解包、执行或预览内部帧。用你自己的本地工具导出合法持有的素材后，可另行导入导出目录。

预览支持常见格式，包括 PNG、JPEG、GIF、WebP、WAV、MP3、OGG、MP4、WebM。SVG、脚本、网页、未知文件和归档不会预览。每批最多索引 20,000 个文件，单件预览上限 256 MiB。用「清空」或刷新释放已选文件。移动端目录支持由系统和浏览器决定，不能选目录时用「选择文件」。

## Quick start

Open **index.html** in a modern Chromium browser. Choose a folder or choose files, then filter or search. Click a supported image, audio or video entry to preview it. Archive candidates are detected by extension and listed only. For folder scanning, browser and operating system support may vary.

The repository contains application code and documentation only. It distributes no game assets, excerpts, indexes, original archives, exported media or game-specific decoder. Use only files you are allowed to access. License: MIT, for this project's source code.

