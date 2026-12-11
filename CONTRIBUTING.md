# 参与贡献指南 (Contributing to FanDuck AI)

感谢你对 **FanDuck AI** 的关注与支持！无论你是提交评测反馈、报告 Bug、改进文档还是贡献代码，都非常欢迎。

---

## 1. 提交问题与评测反馈

目前 **FanDuck AI V1.02** 正处于免费公开评测阶段。如果你遇到崩溃、报错、硬件识别不准确或交互体验不佳：

1. **通过 GitHub Issues 提交**：请优先使用仓库内置的「Bug 反馈」或「功能建议」模板，并尽量附上操作系统版本、CPU/GPU/内存配置及复现步骤。
2. **通过邮件直接反馈**：你也可以随时发送邮件至作者邮箱 [**Dlq1125@outlook.com**](mailto:Dlq1125@outlook.com?subject=FanDuck%20AI%20Feedback)，附上问题截图或说明。

---

## 2. 本地开发环境搭建

1. Fork 并克隆本仓库到本地：
   ```powershell
   git clone https://github.com/FanDuck/FanDuck-AI.git
   cd FanDuck-AI
   ```
2. 安装 Node 与 Python 依赖：
   ```powershell
   npm install
   npm --prefix frontend install
   python -m venv backend\.venv
   .\backend\.venv\Scripts\pip.exe install -r backend\requirements.txt
   ```
3. （可选）拉取本地原生 Vulkan 推理二进制至 `backend/engines/`：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\fetch-engines.ps1
   ```
4. 启动开发调试：
   ```powershell
   npm run dev
   ```

---

## 3. 提交 Pull Request 前的自检清单

在发起 PR 前，请确保通过以下基础校验：

- **前端与 Electron 类型及构建检查**：
  ```powershell
  npm run build
  ```
- **后端自动化回归测试**：
  ```powershell
  .\backend\.venv\Scripts\pytest.exe backend\tests
  ```
- **代码与隐私规范**：
  - 请勿将任何体积庞大的模型权重（`.gguf` / `.safetensors`）、虚拟环境目录（`.venv` / `node_modules`）或包含本机隐私路径的配置文件提交至 Git；
  - 新增桌面 IPC 接口时，请保持 `contextIsolation: true` 并通过 `electron/preload.ts` 进行最小权限暴露；
  - UI 改动请遵循 `frontend/src/index.css` 中的设计令牌（Design Tokens），兼顾深色（Dark）与浅色（Light）双主题显示效果。

---

## 4. 开源协议声明

向本仓库提交代码即代表你同意所贡献的代码遵循本项目的 [**MIT License**](./LICENSE) 进行授权发布。
