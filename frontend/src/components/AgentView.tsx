import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUp,
  Bot,
  ChevronDown,
  FolderOpen,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import { api } from "../services/api";
import type { AgentRun } from "../types";
import { MarkdownContent } from "./Markdown";
import { useToast } from "./Toast";

interface AgentViewProps {
  defaultWorkspace: string;
  availableModels: string[];
  defaultModel: string;
  queuedGoal?: string;
  onConsumeQueuedGoal?: () => void;
}

const AGENT_TEMPLATES = [
  {
    title: "扫描当前工作区目录与文件体积",
    desc: "调用 list_files 工具盘点目录结构并输出可读摘要",
    goal: "请扫描当前工作区根目录的文件与子文件夹结构，并按类别整理一份清晰概览。",
  },
  {
    title: "采集本机硬件与推理环境诊断报告",
    desc: "调用 system_info 工具检查 CPU、内存与显卡显存",
    goal: "请调用系统信息工具检查本机操作系统、CPU 核心、内存占用与显卡状态，并给出本地运行大模型的建议。",
  },
  {
    title: "精确计算模型显存带宽开销",
    desc: "调用 calculate 安全沙盒算术工具",
    goal: "请使用计算工具算出 7.5 * 1024 * 0.62（7B Q4 模型加 KV Cache 的近似显存 MB 数），并解释含义。",
  },
  {
    title: "在工作区生成项目说明草稿",
    desc: "读取目录后自动撰写摘要信息",
    goal: "请先查看当前工作区有哪些文件，然后总结这个目录适合用来做什么开发工作。",
  },
];

export const AgentView: React.FC<AgentViewProps> = ({
  defaultWorkspace,
  availableModels,
  defaultModel,
  queuedGoal,
  onConsumeQueuedGoal,
}) => {
  const { notify } = useToast();
  const [goal, setGoal] = useState("");
  const [workspace, setWorkspace] = useState(defaultWorkspace || ".");
  const [model, setModel] = useState(defaultModel || "qwen2.5-1.5b-instruct-q4_k_m.gguf");
  const [provider, setProvider] = useState("builtin");
  const [maxSteps, setMaxSteps] = useState(5);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<AgentRun[]>([]);

  useEffect(() => {
    if (defaultWorkspace) setWorkspace(defaultWorkspace);
  }, [defaultWorkspace]);

  useEffect(() => {
    if (defaultModel) setModel(defaultModel);
  }, [defaultModel]);

  useEffect(() => {
    void api.listAgentRuns().then(setRuns);
  }, []);

  const handlePickDir = async () => {
    if (window.openlocElectron) {
      const picked = await window.openlocElectron.selectDirectory();
      if (picked) {
        setWorkspace(picked);
        await api.updateSettings({ agent_workspace: picked });
        notify("ok", "已更新 Agent 沙盒工作区", picked);
      }
    } else {
      const manual = window.prompt("输入要绑定的本地工作区路径：", workspace);
      if (manual) {
        setWorkspace(manual);
        await api.updateSettings({ agent_workspace: manual });
      }
    }
  };

  const handleRun = useCallback(
    async (overrideGoal?: string) => {
      const taskGoal = (overrideGoal ?? goal).trim();
      if (!taskGoal || running) return;
      setRunning(true);
      if (!overrideGoal) setGoal("");
      try {
        const res = await api.runAgent({
          goal: taskGoal,
          workspace,
          model,
          provider,
          max_steps: maxSteps,
        });
        setRuns((prev) => [res, ...prev]);
        notify("ok", "Agent 任务执行完毕", `共执行 ${res.steps.length} 个推理与工具步骤`);
      } catch (err) {
        notify("err", "Agent 执行异常", String(err));
      } finally {
        setRunning(false);
      }
    },
    [goal, maxSteps, model, notify, provider, running, workspace]
  );

  useEffect(() => {
    if (queuedGoal && !running) {
      const g = queuedGoal;
      onConsumeQueuedGoal?.();
      void handleRun(g);
    }
  }, [queuedGoal, running, onConsumeQueuedGoal, handleRun]);

  const modelChoices = useMemo(
    () => Array.from(new Set([model, ...availableModels, "qwen2.5:7b", "deepseek-r1:8b"])),
    [availableModels, model]
  );

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">本地自主 Agent</span>
          <span className="tag tag--ok">
            <ShieldCheck size={11.5} /> 路径越界沙盒保护
          </span>
          <span className="page-header__desc mono" title={workspace}>
            {workspace}
          </span>
        </div>

        <div className="page-header__actions">
          <button className="btn btn--sm" onClick={() => void handlePickDir()}>
            <FolderOpen size={13.5} />
            <span>切换工作区目录</span>
          </button>
        </div>
      </header>

      <div className="conv__stream">
        <div className="conv__inner">
          {runs.length === 0 && !running ? (
            <div className="welcome">
              <div className="icon-tile icon-tile--lg icon-tile--violet">
                <Bot size={22} />
              </div>
              <div className="welcome__title">受控沙盒内的自主工具执行</div>
              <div className="t-12 fg-3" style={{ maxWidth: 460 }}>
                Agent 仅能在当前绑定的工作区目录内调用 <code className="mono">list_files</code>、
                <code className="mono">read_file</code>、<code className="mono">write_file</code>、
                <code className="mono">calculate</code> 与 <code className="mono">system_info</code>，每一步推理轨迹完整留存。
              </div>

              <div className="suggest-grid">
                {AGENT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.title}
                    className="suggest"
                    onClick={() => void handleRun(tpl.goal)}
                  >
                    <span className="suggest__title">{tpl.title}</span>
                    <span className="suggest__desc">{tpl.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="stack stack--20">
              {running && (
                <div className="card card--pad row row--gap-12">
                  <div className="typing">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span className="t-12 fg-2">
                    Agent 正在沙盒目录 <code className="mono">{workspace}</code> 内规划步骤并调用本地工具…
                  </span>
                </div>
              )}

              {runs.map((run) => (
                <div key={run.id} className="card card--pad stack stack--12">
                  <div className="row row--between">
                    <div className="row row--gap-12" style={{ minWidth: 0 }}>
                      <div className="icon-tile icon-tile--violet">
                        <Bot size={15} />
                      </div>
                      <div className="grow">
                        <div className="h3 ellipsis">{run.goal}</div>
                        <div className="t-11 fg-3 mono ellipsis">{run.workspace}</div>
                      </div>
                    </div>
                    <div className="row">
                      <span className="tag tag--mono">{run.model}</span>
                      <span className="tag tag--ok num">{run.steps.length} 步</span>
                      <button
                        className="btn btn--ghost btn--xs btn--icon btn--danger"
                        title="删除此条执行记录"
                        onClick={() =>
                          void api.deleteAgentRun(run.id).then(() => {
                            setRuns((prev) => prev.filter((x) => x.id !== run.id));
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {run.steps.length > 0 && (
                    <div className="timeline">
                      {run.steps.map((st) => (
                        <details
                          key={st.step}
                          className="tl-item"
                          open={st.step === run.steps.length}
                        >
                          <summary>
                            <Terminal size={13} color="var(--brand-fg)" />
                            <span className="ellipsis">
                              <strong>步骤 {st.step}</strong> · {st.thought}
                            </span>
                            {st.tool && <span className="tag tag--mono">{st.tool}</span>}
                            <ChevronDown size={13} className="chev" />
                          </summary>
                          {st.observation && <pre>{st.observation}</pre>}
                        </details>
                      ))}
                    </div>
                  )}

                  {run.final_answer && (
                    <div className="answer">
                      <MarkdownContent content={run.final_answer} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Agent Task Composer */}
      <div className="composer-wrap">
        <div className="composer">
          <textarea
            rows={2}
            placeholder="输入要交给本地 Agent 执行的任务目标（Enter 启动执行）…"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleRun();
              }
            }}
          />
          <div className="composer__bar">
            <div className="composer__tools">
              <select
                className="pill"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              >
                <option value="builtin">内置智核引擎 (免安装)</option>
                <option value="strata">Strata 引擎 (MoE 加速)</option>
                <option value="ollama">Ollama 引擎</option>
                <option value="openai_compat">OpenAI 兼容</option>
              </select>

              <select
                className="pill"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                {modelChoices.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                className="pill"
                value={maxSteps}
                onChange={(e) => setMaxSteps(Number(e.target.value))}
              >
                <option value={3}>最多 3 步</option>
                <option value={5}>最多 5 步</option>
                <option value={8}>最多 8 步</option>
              </select>
            </div>

            <button
              className="send-btn"
              disabled={running || !goal.trim()}
              onClick={() => void handleRun()}
              title="启动 Agent 执行"
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
