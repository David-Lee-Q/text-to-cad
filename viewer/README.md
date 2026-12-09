<div align="center">
  <img src="docs/screenshots/01-home.png" alt="iCAD 首页" width="960">
  <h1>iCAD</h1>
  <p>面向工程师的浏览器 CAD 工作台，统一查看 STEP、网格、机器人描述与切片文件</p>
  <p>
    <img src="https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=white" alt="React">
    <img src="https://img.shields.io/badge/Vite-7.3-646CFF?logo=vite&logoColor=white" alt="Vite">
    <img src="https://img.shields.io/badge/Three.js-0.160-000000?logo=three.js" alt="Three.js">
    <img src="https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white" alt="Node.js">
    <img src="https://img.shields.io/badge/MCP-JSON--RPC-6B46C1" alt="MCP">
  </p>
  <p>
    <a href="#特性">特性</a> ·
    <a href="#快速开始">快速开始</a> ·
    <a href="#mcp-接入">MCP 接入</a> ·
    <a href="#项目截图">项目截图</a>
  </p>
</div>

iCAD 把 CAD 审查中分散的步骤收进一个页面：打开模型、浏览目录、复制稳定的 `#...` 引用、查看机器人状态、让 AI 助手执行操作。后端支持本地文件系统与 Vercel Blob 两种资产来源。

## 特性

- 目录即工作区：扫描 `?dir=` 指定的根目录，侧边栏同步目录树，支持本地文件与托管目录。
- 多格式预览：STEP/STP、STL、3MF、GLB、G-code、DXF、URDF、SRDF、SDF 在同一工作台打开。
- STEP 结构分析：读取隐藏的 GLB/拓扑 sidecar，支持装配树、面与边拾取、CAD 引用复制和参数调节。
- GLB 纹理还原：解析 PBR 材质与 `EXT_texture_webp` 贴图，按 UV 采样基础色贴图生成顶点色，金属灰与彩色贴花可正常显示。
- 机器人工作区：URDF/SDF 关节树、SRDF 规划组，可选 MoveIt2 WebSocket 做 IK 与运动规划。
- AI 助手与 MCP：内置对话面板；MCP 客户端可远程打开文件、上传文件、执行自然语言演示。
- 账号与密钥：手机号注册、scrypt 密码哈希、HttpOnly 会话 Cookie；MCP Key 支持查看、复制、轮换与停用。
- 首次引导：聚光灯分步引导文件浏览器、AI 助手、帮助、主题与账号入口。

## 在线体验

- 预览地址：https://code.cosmoplat.cn/api/v1/p/aa759fef-750f-406a-bfa3-8d2adf3b979c/4178
- 演示账号：首次访问使用 11 位手机号注册，密码至少 6 位。
- MCP 设置页：登录后访问 `/mcp` 创建或查看 API Key。

预览服务监听 `4178` 端口，根路径 `/` 即工作台首页。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 前端 | React 18.3、Vite 7.3、Tailwind CSS 4、Radix UI、lucide-react |
| 三维渲染 | Three.js 0.160、Draco 解码器、GLTFLoader |
| 共享运行时 | `packages/cadjs`（解析、渲染、拓扑、快照）、`packages/implicitjs` |
| 后端 | Node.js 22、原生 HTTP 服务、Vercel Serverless 适配层 |
| 数据 | 本地 JSON 持久化、Vercel Blob 托管目录 |
| 集成 | MCP JSON-RPC 2024-11-05、可选 Python CAD 运行时、MoveIt2 WebSocket |

## 快速开始

安装依赖并构建：

```bash
npm install
npm run build
```

启动生产服务：

```bash
./start.sh
```

访问 `http://127.0.0.1:4178/`。默认模型根目录为 `/workspace/models`，可通过 `--dir` 修改。

停止服务：

```bash
./stop.sh
```

开发模式：

```bash
npm run dev -- --host 127.0.0.1
```

打开 Vite 输出的地址，并附加目录与文件参数：

```text
?dir=/absolute/path/to/root&file=assemblies/robot-arm/robot-arm.step
```

服务端可用参数：

```bash
npm run serve -- --dir /path/to/root --host 0.0.0.0 --port 4178
```

`npm run serve` 是打包运行时使用的入口，端口被占用时会向后寻找空闲端口，并在最后一行输出 `{"url":...,"port":...}`。`npm run agent:start -- --dir <path>` 仅存在于源码仓库，用于自动选择 dev/serve 模式并复用兼容的查看器实例。

运行测试：

```bash
npm run test
```

## 功能模块

### 模型查看与审查

- 侧边栏按目录结构列出模型，支持搜索、过滤与文件信息查看。
- STEP 装配支持零件树、面/边选择、隐藏与隔离。
- 面与边可复制为稳定 CAD 引用，便于在对话或工单中复用。
- 网格模型支持线框、实体、边线显示切换与视图复位。
- G-code 显示打印路径与层信息，DXF 显示二维轮廓，3MF 显示多材质网格。

### 机器人与运动规划

- URDF/SDF 展示关节层级、连杆与关节类型。
- SRDF 展示规划组、末端执行器与禁用碰撞对。
- 配置 `VIEWER_MOVEIT2_WS_URL` 后可进行 IK 求解与路径规划。

### AI 助手与自然语言演示

- 对话面板保存最近 200 条消息，按账号隔离。
- MCP 的 `run_demo` 把中文指令解析为有序动作：打开文件、切换线框、旋转、截图等。
- 前端约每 1.2 秒轮询演示队列，执行结果写入报告，`demo_status` 可查询最近 10 次结果。

### 账号与 MCP 管理

- 手机号注册与登录，密码使用 scrypt 哈希，会话 Cookie 有效期 7 天。
- `/mcp` 页面集中管理 API Key：创建、查看、复制、轮换、停用、删除。
- Key 以 `sk-` 开头，服务端保存 SHA-256 摘要与 AES-256-GCM 加密副本。

## MCP 接入

MCP 端点为 `POST /api/mcp`，使用 API Key 鉴权。客户端配置示例：

```json
{
  "mcpServers": {
    "icad": {
      "type": "http",
      "url": "https://your-host/api/mcp",
      "headers": {
        "Authorization": "Bearer sk-your-api-key"
      }
    }
  }
}
```

在 `/mcp` 页面生成 Key 后填入客户端。远程连接器无需账号密码：`open_viewer` 返回一次性登录链接，有效期 2 分钟，打开后写入会话 Cookie 并跳转到查看器或指定文件。

| 工具 | 用途 |
| --- | --- |
| `list_capabilities` | 返回中文能力清单，远程客户端应先调用 |
| `list_files` | 列出目录下的模型文件 |
| `search_files` | 按关键词搜索文件 |
| `file_info` | 查看文件大小、类型与修改时间 |
| `open_viewer` | 生成免密登录链接，可指定文件 |
| `open_file` | 打开目录内文件，`file` 参数为动态枚举 |
| `upload_file` | 以 base64 上传文件并默认打开 |
| `run_demo` | 执行自然语言演示指令 |
| `demo_status` | 查询最近演示报告 |
| `generation_status` | 查询 STEP 资产生成状态 |
| `server_info` | 返回服务端目录与运行信息 |

`initialize` 的 `instructions` 要求客户端在收到任何输入时先调用 `list_capabilities`，展示中文编号选项后再执行具体工具。

## 项目截图

| 工作台首页 | STEP 查看 |
| --- | --- |
| ![工作台首页](docs/screenshots/01-home.png) | ![STEP 查看](docs/screenshots/02-step-viewer.png) |

| 机器人工作区 | 本地文件浏览 |
| --- | --- |
| ![机器人工作区](docs/screenshots/04-robot.png) | ![本地文件浏览](docs/screenshots/10-local-files.png) |

| AI 助手 | MCP 设置 |
| --- | --- |
| ![AI 助手](docs/screenshots/12-ai-chat.png) | ![MCP 设置](docs/screenshots/17-mcp-settings.png) |

## 数据与持久化

- 账号与会话：`VIEWER_AUTH_DATA_DIR` 下的 `users.json`（权限 600）与 `session-secret`，默认目录为 `.icad-data`。
- 聊天记录：`chats/<userId>.json`，每账号独立。
- 模型资产：`VIEWER_ASSET_BACKEND=local-fs` 读取本地目录；`vercel-blob` 读取托管 Blob 目录中的 `catalog.json`。
- MCP Key：同一 `users.json` 保存哈希与加密副本，每个账号最多 10 个有效 Key。
- 目录选择：`?dir=` 写入标签页级 `sessionStorage`，同一标签页后续导航可省略该参数。

轮换 `session-secret` 后，旧 Key 的加密副本无法解密，需要重新生成 Key。

## 配置说明

| 变量 | 说明 |
| --- | --- |
| `VIEWER_ASSET_BACKEND` | `local-fs` 或 `vercel-blob` |
| `VIEWER_DEFAULT_DIR` | 默认模型根目录 |
| `VIEWER_DEFAULT_FILE` | 默认打开的相对文件路径 |
| `VIEWER_ALLOWED_HOSTS` | 额外允许的 Host，逗号分隔 |
| `VIEWER_AUTH_DATA_DIR` | 账号与会话数据目录 |
| `VIEWER_CAD_PYTHON` | STEP 重建使用的 Python 解释器 |
| `VIEWER_CAD_PYTHONPATH` | `cadpy` 源码路径 |
| `VIEWER_MOVEIT2_WS_URL` | MoveIt2 WebSocket 地址 |
| `VIEWER_SERVER_LIFETIME_MS` | 服务自动退出时间，未设置时常驻 |
| `VIEWER_GITHUB_URL` | 顶栏 GitHub 与版本链接目标 |
| `VIEWER_DISCORD_URL` | 顶栏 Discord 链接目标 |
| `VIEWER_VERCEL_BLOB_PREFIX` | Blob 目录前缀或公开访问 URL |
| `VIEWER_VERCEL_BLOB_READ_WRITE_TOKEN` | 本地上传脚本使用的写令牌 |

完整示例见 `.env.example`。

## 项目结构

```text
viewer/
├── src/client/           React 应用、工作台、认证与设置页面
├── src/server/           本地服务、认证、MCP、演示队列、资产后端
├── api/cad/              Vercel Serverless 适配层
├── packages/cadjs/       CAD 解析、渲染、拓扑与快照运行时
├── packages/implicitjs/  隐式建模运行时
├── packages/cadpy/       STEP 生成与参数化 Python 包
├── public/draco/         Draco 解码器静态资源
├── docs/                 后端、存储、MoveIt2 文档与截图
├── scripts/              开发启动器、测试运行器、Blob 上传脚本
└── moveit2_server/       可选 MoveIt2 WebSocket 后端
```

## 部署

本地或容器部署：

```bash
npm ci
npm run build
./start.sh
```

服务默认监听 `127.0.0.1:4178`，容器或远程预览需在 `start.sh` 中将 `HOST` 改为 `0.0.0.0`，或在 `npm run serve` 时传入 `--host 0.0.0.0`。

Vercel 部署使用 `vercel.json`：构建 `dist/`，将 `/__cad/*` 重写到 `api/cad/*`。托管模式仅提供只读目录与文件访问，不执行 STEP 重建。

生产数据目录应挂载持久卷，并将 `VIEWER_AUTH_DATA_DIR` 指向该卷。

## 交付文档

- [后端存储契约](docs/backend.md)
- [浏览器存储归属](docs/storage.md)
- [MoveIt2 服务](docs/moveit2-server.md)
- 应用内帮助页：登录后点击顶栏帮助入口

## 安全说明

- `.env`、`.icad-data`、账号文件与令牌文件不进入版本库。
- API Key 仅以 `sk-` 前缀展示，明文只在创建或主动查看时返回。
- 服务端比较 SHA-256 摘要，加密副本使用由 `session-secret` 派生的密钥。
- 会话 Cookie 为 HttpOnly、SameSite=Lax；所有 `/__cad/*` 与 `/api/mcp` 请求都要求鉴权。
- 上传文件写入模型根目录下的 `本地文件/`，文件名会被规范化。

## 仓库

- GitHub：https://github.com/David-Lee-Q/text-to-cad

## 许可证

MIT License，见 [LICENSE](../LICENSE)。
