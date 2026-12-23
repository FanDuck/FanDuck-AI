<div align="center">

<img src="./build/icon.png" alt="FanDuck AI Logo" width="96" height="96" />

# FanDuck AI

**零配置 · 开箱即用的本地全模态 AI 桌面工作站**  
*Zero-Config, Self-Contained Local Multimodal AI Desktop Studio*

[![Version](https://img.shields.io/badge/Version-V1.03-10b981?style=flat-square)](./CHANGELOG.md)
[![License](https://img.shields.io/badge/License-MIT-3b82f6?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64%20%7C%20macOS%20(Planned)-1f2937?style=flat-square)](#跨平台与开源演进路线)
[![Engines](https://img.shields.io/badge/Built--in-llama.cpp%20%2B%20sd.cpp%20(Vulkan%2FCPU)-f59e0b?style=flat-square)](#技术架构)
[![Privacy](https://img.shields.io/badge/Privacy-100%25%20Local%20%26%20Offline-059669?style=flat-square)](#核心特性)
[![Feedback](https://img.shields.io/badge/Feedback-Dlq1125%40outlook.com-6366f1?style=flat-square)](mailto:Dlq1125@outlook.com?subject=FanDuck%20AI%20V1.02%20Feedback)

<p align="center">
  <a href="#项目简介">项目简介</a> •
  <a href="#界面与功能预览">界面预览</a> •
  <a href="#核心特性">核心特性</a> •
  <a href="#快速上手">快速上手</a> •
  <a href="#源码构建指南">源码构建</a> •
  <a href="#本地-openai-兼容-api">本地 API</a> •
  <a href="#跨平台与开源演进路线">演进路线</a> •
  <a href="#问题反馈与联系作者">问题反馈</a>
</p>

![FanDuck AI Hero Banner](./blog/images/01-cover.png)

</div>

---

## 项目简介

**FanDuck AI** 是由 **FanDuck** 独立设计与开发的本地全模态 AI 桌面客户端，致力于解决传统本地 AI 工具“环境配置繁琐、依赖庞大、命令行门槛高、多软件割裂”的痛点。

安装包内部直接集成 **`llama.cpp`** 与 **`stable-diffusion.cpp`** 双原生 C++ 推理引擎（自动适配 NVIDIA / AMD / Intel 核显 **Vulkan** 硬件加速及纯 CPU 运行），同时原生支持 **Strata（大型 MoE 混合卸载引擎）**、**Ollama** 与 **ComfyUI** 无缝协同。用户无需安装 Python、无需手动折腾 CUDA 驱动或终端命令，双击安装即可在本地离线完成 **大语言模型流式对话、专业级 Stable Diffusion 绘画（文生图 / 图生图 / 局部涂抹重绘 / PNG 咒语解析）、中文提示词视频生成、本地沙盒自主 Agent 以及模型高速拉取管理**。

> **📢 免费公开评测说明**  
> 当前 **FanDuck AI V1.03** 采用 **MIT 协议完全免费开源**，现正处于**免费公开评测阶段**。欢迎广大开发者与 AI 爱好者下载试用并通过 GitHub Issues 或邮箱（[**Dlq1125@outlook.com**](mailto:Dlq1125@outlook.com)）提交评测体验与改进建议！

---

## 界面与功能预览

### 1. 零配置工作台概览与硬件算力自检
自动探测本机 CPU、内存、显卡显存与加速后端（Vulkan / CUDA / Metal / CPU），智能给出当前硬件最匹配的模型参数规模与量化等级建议。

![工作台概览与硬件体检](./blog/images/02-overview.png)

### 2. 全模态本地创作：AI 绘图工坊 × 原生中文提示词视频生成
支持文生图、参考图风格重绘（图生图）、一键 2x 高清放大；视频工坊内置中文视觉语义与镜头语言解析器，无需背诵英文 Tag，直接输入中文描述即可合成平滑运镜动画。

![AI 绘图与中文视频生成](./blog/images/03-multimodal.png)

### 3. 国内高速镜像模型库 × 原生 PC 桌面系统托盘体验
内置 **HF-Mirror 国内高速源** 与 HTTP Range 断点续传，支持自定义模型存储盘符（告别 C 盘爆满）；完整支持关闭隐藏至系统托盘、单击图标秒开、窗口置顶与全局快捷键。

![模型中心与原生 PC 桌面设置](./blog/images/04-hub-desktop.png)

---

## 核心特性

| 模块 | 核心能力说明 |
| :--- | :--- |
| **⚡ 内置双原生推理引擎** | 开箱内置 `llama.cpp`（`.gguf` 大模型直跑）与 `stable-diffusion.cpp`（`.safetensors` 绘图/视频帧渲染），支持跨品牌 GPU **Vulkan** 硬件加速与 CPU 推理，零外部依赖即可运行。 |
| **🔌 Strata / Ollama 生态协同** | 原生支持 **Strata 高性能 MoE 混合卸载引擎（`:18000/v1`，一键下载安装与唤醒）**，适合中小显存 + 大内存越级运行 30B~120B+ MoE 模型；同时自动探测唤醒 **Ollama** 并兼容 **ComfyUI**。 |
| **💬 本地大模型对话** | 毫秒级 SSE 流式响应，支持 `DeepSeek-R1` `<think>` 思考过程折叠面板、代码语法展示与一键复制、System Prompt 预设、上下文长度与采样参数调节、SQLite 本地历史会话持久化。 |
| **🎨 Stable Diffusion 专业工作台** | 四大模式合一：**文生图**、**图生图**、**交互式画笔局部涂抹重绘 (`Inpaint`)**、**PNG 咒语元数据解析 (`PNG Info` 一键同款复刻)**；支持 **AI 扩写咒语**、`Ctrl+↑/↓` 词条权重微调、10 款大师画风预设、**LoRA 微调权重挂载**、`DPM++ 2M / Karras` 等专业采样器、`CLIP Skip`、**Hires.fix 潜空间高清修复**、无缝贴图与 `1~4 张` 四宫格抽卡对比。 |
| **🎬 中文提示词视频生成** | 原生支持纯中文场景与运镜指令（平滑推进、环绕运镜、全景拉远、水面波光、漫天飘雪、流光粒子等），支持文生视频与首帧图生视频，异步渲染进度实时追踪。 |
| **🤖 本地沙盒自主 Agent** | 基于 ReAct（思考 → 工具调用 → 观察 → 迭代）多步推理循环，可绑定任意本地工作区目录，内置安全沙盒文件读写、目录检索、表达式计算与硬件诊断工具，全链路轨迹可视化。 |
| **📦 高速模型资产中心** | 一键切换 **HF-Mirror 国内高速镜像** / HuggingFace 官方源 / Ollama 官方库，支持暂停、恢复、断点续传、导入本地已有 `.gguf` / `.safetensors` 权重及一键更改模型保存盘符。 |
| **🖥️ 原生 PC 桌面端体验** | 支持右上角 `×` 隐藏至右下角系统托盘、**单击托盘图标秒开窗口**、全中文托盘右键菜单、**窗口始终置顶**、**开机自动静默启动**、多显示器窗口尺寸坐标记忆、`Ctrl+Alt+F` 全局呼出与 `Ctrl+K` 命令面板。 |
| **🔒 100% 离线隐私安全** | 所有对话记录、生成图片、视频素材与模型权重均存储在本地磁盘，无强制登录、无云端遥测、无广告打扰。 |

---

## 快捷键与桌面交互速查

| 快捷键 / 操作 | 功能说明 |
| :--- | :--- |
| `Ctrl + Alt + F` | **全局呼出 / 隐藏主窗口**（在任意桌面软件中均可一键唤起 FanDuck AI） |
| `Ctrl + K` | 打开应用内 **全局命令面板**（快速跳转工作区、切换模型、开关主题、置顶/隐藏窗口） |
| `Ctrl + 1` ~ `Ctrl + 6` | 快速切换六大核心工作区（概览 / 大模型 / 绘图 / 视频 / Agent / 模型与系统） |
| `Ctrl + Enter` | 在绘图工坊、视频生成、Agent 页面立即提交生成任务 |
| `单击` 系统托盘小鸭子图标 | 立即恢复并聚焦主窗口 |
| `右键` 系统托盘小鸭子图标 | 打开快捷菜单（直达 6 大工作区、切换窗口置顶、开机自启、关闭行为或彻底退出） |

---

## 快速上手

### 方式一：普通用户直接安装（推荐）

1. 前往本仓库 [**Releases**](../../releases) 页面下载最新 Windows 安装包 **`FanDuck-AI-Setup-V1.03-x64.exe`**；
2. 双击运行安装向导（支持自定义安装路径，桌面自动生成小鸭子快捷方式）；
3. 打开 **FanDuck AI**：
   - 前往左侧 **「模型与系统 → 精选一键安装」**（可先在上方将存储目录改到空间充足的 D 盘/E 盘）；
   - 点击任意推荐模型（例如零门槛极速首选 `qwen2.5-1.5b-instruct-q4_k_m.gguf` 或绘图模型 `DreamShaper8_LCM.safetensors`）一键高速下载；
   - 下载完成后直接点击 **「立即对话」** 或 **「立即生图」** 即可离线畅玩！

---

## 源码构建指南

如果你是开发者，希望在本地阅读源码、二次开发或自行编译打包安装包，请按以下步骤操作。

### 环境前置要求

- **操作系统**：Windows 10 / 11 (x64)（macOS 适配开发中）
- **Node.js**：`>= 20.0.0`（含 npm）
- **Python**：`>= 3.10`（建议 `3.11`）

### 1. 克隆仓库并安装前后端依赖

```powershell
git clone https://github.com/FanDuck/FanDuck-AI.git
cd FanDuck-AI

# 1) 安装根目录 Electron 依赖与前端 React 依赖
npm install
npm --prefix frontend install

# 2) 创建 Python 虚拟环境并安装后端依赖
python -m venv backend\.venv
.\backend\.venv\Scripts\pip.exe install -r backend\requirements.txt
```

### 2. 一键拉取内置原生 Vulkan 推理引擎（可选，打包完整自包含版必选）

为保持 Git 仓库轻量，预编译的 `llama.cpp` 与 `stable-diffusion.cpp` 原生二进制文件未直接提交在 Git 历史中。运行内置脚本即可从官方 Release 自动下载并解压至 `backend/engines/`：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\fetch-engines.ps1
```

### 3. 启动本地热重载开发模式

```powershell
# 同时启动 FastAPI 后端 (18421) + Vite 前端 (5173) + Electron 桌面端
npm run dev

# 或仅启动 Web 调试模式（浏览器访问 http://127.0.0.1:5173）
npm run dev:web
```

### 4. 运行自动化测试与生产环境打包

```powershell
# 运行后端 API 与核心单元自动化测试
.\backend\.venv\Scripts\pytest.exe backend\tests

# 编译前端静态资源与 Electron TypeScript 主进程
npm run build

# 使用 PyInstaller 冻结后端并生成 Windows NSIS 安装包 (输出至 release/ 目录)
npm run dist:win
```

---

## 本地 OpenAI 兼容 API

**FanDuck AI** 启动后会在本机 `127.0.0.1:18421` 自动暴露兼容 OpenAI 规范的接口，可直接接入 Cursor、Continue、LangChain、OpenWebUI 或你自己的脚本：

- **Base URL**: `http://127.0.0.1:18421/v1`
- **API Key**: `local-fanduck`（本地免鉴权，任意非空字符串即可）

### Python 调用示例

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:18421/v1",
    api_key="local-fanduck",
)

resp = client.chat.completions.create(
    model="qwen2.5-1.5b-instruct-q4_k_m.gguf",
    messages=[{"role": "user", "content": "用三句话介绍本地运行大模型的优势"}],
    stream=True,
)

for chunk in resp:
    delta = chunk.choices[0].delta.content
    if delta:
        print(delta, end="", flush=True)
```

---

## 技术架构

![FanDuck AI 架构与路线图](./blog/images/05-architecture-roadmap.png)

```text
FanDuck-AI/
├── build/                      # 高清多尺寸应用图标 (icon.ico / icon.png) 与 NSIS 安装脚本 (installer.nsh)
├── scripts/
│   ├── afterPack.js            # Electron 打包后自动写入 EXE 图标与版权版本元数据钩子
│   └── fetch-engines.ps1       # 一键拉取 llama.cpp & stable-diffusion.cpp Vulkan 原生运行时
├── electron/
│   ├── main.ts                 # Electron 主进程：后端 Sidecar 守护、系统托盘、全局热键、窗口持久化、中文菜单
│   └── preload.ts              # ContextBridge 安全隔离 IPC 通信桥
├── frontend/                   # React 19 + TypeScript + Vite 桌面级工作站界面
│   └── src/
│       ├── components/         # 六大核心工作区视图、全局命令面板 (Ctrl+K)、通知系统与关于弹窗
│       ├── services/           # Typed REST & SSE 流式客户端封装
│       └── index.css           # 设计令牌系统（深浅双主题、离线内嵌 Inter / JetBrains Mono 可变字体）
├── backend/                    # Python FastAPI 本地推理编排与资产调度中枢
│   ├── server_entry.py         # PyInstaller 独立可执行进程入口
│   ├── tests/                  # Pytest 接口与全模态功能回归测试套件
│   └── app/
│       ├── adapters/           # 统一推理适配层：llamacpp_engine / sdcpp_engine / Ollama / ComfyUI / 视频合成
│       ├── agent/              # ReAct 多步自主推理循环与安全沙盒工具集
│       ├── core/               # 跨平台硬件探测算力分级、HF-Mirror 断点续传下载器、SQLite 持久化存储
│       └── routers/            # FastAPI 路由模块（system / models / chat / image / video / agent / openai_api）
└── electron-builder.yml        # Windows NSIS 与 macOS DMG 跨平台打包清单
```

---

## 跨平台与开源演进路线

- [x] **V1.00 — 核心全模态底座**：完成 Electron + React 19 + FastAPI 本地协同架构，打通 LLM、绘图、视频与沙盒 Agent 四大工作区及 HF-Mirror 断点续传下载中心。
- [x] **V1.01 — 双原生引擎内置**：集成 `llama.cpp` 与 `stable-diffusion.cpp` Vulkan/CPU 双原生推理引擎，实现脱离外部服务依赖的真正“开箱即用”。
- [x] **V1.02 — FanDuck AI 品牌升级与原生 PC 桌面优化**：
  - 全新极简几何小鸭子视觉标识与深浅双主题细节打磨；
  - 视频生成工坊支持纯中文提示词语义解析与动态镜头合成；
  - 完整原生 PC 桌面特性（关闭隐藏至系统托盘、单击秒开、全中文托盘右键菜单、窗口始终置顶、开机静默自启、`Ctrl+Alt+F` 全局呼出）。
- [x] **V1.03 — Stable Diffusion 专业工作台 & Strata MoE 引擎升级（当前公测版）**：
  - 升级四大经典 SD 绘图模式（文生图 / 图生图 / 交互式画笔局部重绘 Inpaint / PNG Info 咒语解析与一键复刻）；
  - 新增 AI 魔法咒语扩写、10 款大师画风流派、LoRA 权重挂载、专业采样器/调度器、CLIP Skip、Hires.fix 高清修复与 1~4 张四宫格抽卡；
  - 原生接入 **Strata** 高性能 MoE 混合卸载引擎（支持一键下载官方安装程序、一键唤醒与流式对话/Agent 协同）。
- [ ] **V1.10 — macOS Apple Silicon 原生支持**：新增 `Metal / MLX` 统一内存硬件加速适配器并发布 `.dmg` 安装包。
- [ ] **V1.20+ — 本地知识库与可持续发展专业模块**：
  - 支持本地 PDF / Markdown / 代码库 RAG 检索增强与语音多模态交互；
  - *开源说明*：当前 **V1.03** 核心功能完全免费开源（MIT License）；未来为支撑项目的长期维护与深度研发，部分高阶生产力工作流或专业插件模块可能会采取闭源维护，而核心本地模型下载与推理基础版将持续保持免费、纯净、无广告。

---

## 贡献指南

非常欢迎通过提交 Issue 或 Pull Request 参与共建！详细开发规范请参阅 [**CONTRIBUTING.md**](./CONTRIBUTING.md)。

---

## 问题反馈与联系作者

本项目正在进行**免费公开评测**，如果你在安装、下载模型或运行推理时遇到任何问题，或者有任何功能建议，欢迎随时联系我：

- **作者**：**FanDuck**
- **问题反馈邮箱**：[**Dlq1125@outlook.com**](mailto:Dlq1125@outlook.com?subject=FanDuck%20AI%20V1.02%20%E9%97%AE%E9%A2%98%E5%8F%8D%E9%A6%88)
- **GitHub Issues**：欢迎使用仓库内置的 Bug 报告与功能建议模板提交反馈

---

## 开源协议与致谢

本项目基于 [**MIT License**](./LICENSE) 开源（Copyright © 2026 **FanDuck**）。

底层原生推理能力致敬并感谢开源社区优秀项目：
- [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp)
- [leejet/stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)
- [Ollama](https://ollama.com/)、[Niko1221/Strata](https://github.com/Niko1221/Strata) & [ComfyUI](https://github.com/comfyanonymous/ComfyUI)

如果 **FanDuck AI** 对你有帮助，欢迎点亮右上角 ⭐ **Star** 支持！
