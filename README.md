# 方格记忆卡

方格作文纸 × 朱红批改印章风格的英语六级词汇记忆卡(SRS 间隔重复),PWA 适配 iPhone。

在线版:https://2357-qaz.github.io/fangge-cards/

## 功能

- **今日任务**每天自动安排:错词前 10(最久未复习优先)+ 全部到期复习 + 20 个新词（真题核心词优先，其他按原列表序）
- 28 组共 2647 词（原 24 组 + 4 组真题新增词，每组最多 100）,简版 SM-2 间隔重复,错词单独进第二轮
- 手机手势:**左滑** 不认识 · **右滑** 认识 · **下滑** 眼熟 · **左屏缘右滑** 返回
- 进度存本机(localStorage),「导出进度 / 导入进度」JSON 备份搬家

## 安装到 iPhone 主屏(强烈建议)

Safari 打开 → 分享按钮 → **添加到主屏幕**。

为什么:home-screen PWA 不受 Safari「7 天未访问即清空站点数据」限制,进度才留得住;tab 模式下浏览器自带的左缘返回手势优先于页面手势(standalone 模式无此问题)。

## 文件

- `index.html` — 站点入口(由外层 `gen_decks.ps1` 从模板生成)
- `manifest.webmanifest` + `sw.js` — PWA 清单与离线缓存
- `icon-192.png` / `icon-512.png` / `maskable-512.png` / `apple-touch-icon.png` — 「记」印章图标(由外层 `gen_icons.ps1` 生成)

## 六级真题核心词更新（2026-12）

来源：[wangjiuyi543-ui/cet6-vocabulary](https://github.com/wangjiuyi543-ui/cet6-vocabulary)，MIT 许可（完整许可已保留于 `index.html`）。使用上游基于 2020–2025 年 35 套真题筛选的 Top500 精炼词表（blob `2abbe4de100358caa54eaae2822ee0cb2c5a5f05`）。剔除 18 个疑似截断、错误或不适宜的词形；482 个有效核心词中 180 个已在原库，新增 302 个。保留全部原 2345 张卡及其分组 ID、拼写、音标和释义，原 localStorage 键及进度格式不变。

新增卡片优先采用上游中文释义，缺失释义人工补写，新增卡片暂无音标；未对上游每条词频及释义进行独立真题/词典复核。每日任务仍优先处理错词和到期复习，新词按真题核心排名优先排列。完整 5821 条原始统计不直接导入。

PWA 更新：`sw.js` 缓存版本升至 v5，旧缓存将在新版 service worker 激活后清理，不涉及 localStorage 学习进度。
