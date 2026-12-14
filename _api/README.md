# 方格记忆卡制卡服务

网页的「AI 制卡 → API」只依赖下方的接口约定。仓库提供一个小范围试用的 Node.js 实现，默认调用 [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)。网页仍可独立发布，手动使用 ChatGPT 无需运行本服务。

## 启动

在可运行 Node.js 22 或更高版本的服务器上，保留本目录及上级的 `drafts.js` 和 `core.js`。服务没有额外 npm 依赖。在部署平台的运行时环境或密钥管理中设置下列变量，勿把密钥和访问码写进仓库、前端包、URL 或公开构建日志。

| 变量 | 用法 |
| --- | --- |
| `FANGGE_ORIGIN` | 允许访问的网页来源。当前网页填 `https://2357-qaz.github.io`，本地调试可填 `http://127.0.0.1:8080`。不带路径和末尾斜线。 |
| `FANGGE_ACCESS_TOKEN` | 独立生成的随机访问码，至少 24 个字符，例如用 `openssl rand -hex 32` 生成。仅给试用者，泄露后应更换。 |
| `OPENAI_API_KEY` | 模型密钥，仅放在服务端，与访问码分开。 |
| `FANGGE_MODEL` | 填账号可用且支持[图片输入](https://platform.openai.com/docs/guides/images-vision)与[结构化输出](https://platform.openai.com/docs/guides/structured-outputs)的模型 ID。 |
| `HOST`、`PORT` | 默认监听 `127.0.0.1:8787`。建议由同机 HTTPS 反向代理对外提供服务。 |
| `FANGGE_RPM` | 每个进程每分钟的请求上限，默认 6，同时最多处理 2 个模型请求。 |

在仓库根目录运行以下命令。

```sh
node _api/server.cjs
```

将 HTTPS 服务的 `/v1/cards` 转发到本进程的同一路径，保留 Origin 和 Authorization 请求头，允许 OPTIONS 和 POST，允许 6 MB 的请求体并为模型预留至少 75 秒。不要在代理中记录请求体、响应正文和授权头，也不要缓存响应。静态网页更新不会替你启动或托管此进程。

在网页「设置 → 制卡 API 设置」中输入完整 HTTPS 地址（含 `/v1/cards`）和服务访问码，点「保存设置」。网页在本机 IndexedDB 保存地址、密文和不可导出的 CryptoKey，服务地址绑定到 AES-GCM 附加数据。可在同一处清除。本机加密无法防止同源脚本调用凭证，公开使用时应划分独立来源和用户账户。

开发时可将网页和后端都放在同一台电脑的回环地址上。网页可用 `python3 -m http.server 8080 --bind 127.0.0.1` 在无密钥文件的仓库根目录启动。浏览器中的 localhost 指向当前设备。

## 接口约定

请求为 `POST /v1/cards`，使用 `Authorization: Bearer <服务访问码>` 和 `Content-Type: application/json`。PDF、PowerPoint 和 Word 在浏览器中提取为笔记与 JPEG 图片，沿用同一接口。网页仅发送本次确认的笔记和图片，两个字段都需提供，其中至少一个非空。笔记上限 24,000 字符，最多 4 个 JPEG data URL，每个上限 1,400,000 字符。服务不接受远程图片链接。

自动分类时省略 `format`。指定卡型可传 `vocabulary`、`concept`、`formula`、`cloze`、`contrast` 或 `qa`，六级默认指定 `vocabulary`。服务使用与客户端相同的卡型定义，按请求约束结构化输出。已有服务需同步更新 `server.cjs`、`../drafts.js` 和 `../core.js` 并重启进程。

```json
{"notes":"对方阵 A，det A 非零当且仅当 A 可逆。","images":[]}
```

成功返回 HTTP 200，卡片数组包含 1 到 40 项。服务和网页各做一次字段校验。正反面各限 12,000 字符，章节名最多 48 字，来源最多 500 字。章节与来源不明时留空。每张卡包含 kind、chapter、front、back、detail、gap、verdict、source 八个字符串字段，空白补充项在校验后可以省略。detail 为补充信息或公式的适用条件，gap 为用【】标出一个答案的完整例句，各限 2,000 字。填空卡在 front 留一处 `___`，答案放 back。辨析卡的 verdict 必须为「正确」或「错误」，依据放 back。返回值不包含用户和卡组编号、图片或学习记录。

```json
{"cards":[{"kind":"formula","chapter":"矩阵","front":"方阵 $A$ 可逆的行列式判据是什么？","back":"$\\det A \\ne 0$。","detail":"A 为方阵","source":""}]}
```

请求有误返回 400、413 或 415，授权或来源错误返回 401 或 403，无有效结果返回 422，限流返回 429，上游异常通常返回 502。应用不回传上游报错正文。运行 `node --test tests/assistant.test.cjs` 可用模拟上游验证请求、授权、限流和格式，无需真实密钥。

## 试用范围

模型请求设置 `store: false`，服务本身不落盘保存材料。实际处理仍要经过运行服务的主机和模型提供方。试用前核对各自的数据处理要求和费用。取消会尝试中止请求，已经执行的推理仍可能计费。

当前实现使用单个试用访问码，进程重启会重置限流计数。公开收费前，应接入真实账户、短期令牌、按用户的持久额度与用量结算、费用上限及滥用防护。可以保留上述网页接口，替换服务端认证和模型适配。来源校验不能代替账户认证。
