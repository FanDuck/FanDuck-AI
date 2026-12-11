import React, { useState } from "react";
import { BrainCircuit, Check, ChevronRight, Copy } from "lucide-react";

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="codeblock">
      <div className="codeblock__head">
        <span>{lang || "text"}</span>
        <button className="btn btn--ghost btn--xs" onClick={handleCopy}>
          {copied ? <Check size={12} color="var(--ok)" /> : <Copy size={12} />}
          {copied ? "已复制" : "复制代码"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code key={idx} className="inline">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderProse(prose: string): React.ReactNode[] {
  const blocks: React.ReactNode[] = [];
  const lines = prose.split("\n");
  let listBuf: string[] = [];
  let paraBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length > 0) {
      blocks.push(<p key={`p-${blocks.length}`}>{renderInline(paraBuf.join("\n"))}</p>);
      paraBuf = [];
    }
  };

  const flushList = () => {
    if (listBuf.length > 0) {
      blocks.push(
        <ul key={`ul-${blocks.length}`}>
          {listBuf.map((li, i) => (
            <li key={i}>{renderInline(li)}</li>
          ))}
        </ul>
      );
      listBuf = [];
    }
  };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      flushPara();
      flushList();
      blocks.push(<h3 key={`h-${blocks.length}`}>{renderInline(trimmed.replace(/^#{1,3}\s+/, ""))}</h3>);
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      flushPara();
      listBuf.push(trimmed.replace(/^([-*•]|\d+\.)\s+/, ""));
      continue;
    }
    flushList();
    paraBuf.push(raw);
  }
  flushPara();
  flushList();
  return blocks;
}

export const MarkdownContent: React.FC<{ content: string; streaming?: boolean }> = ({
  content,
  streaming,
}) => {
  let thought = "";
  let body = content;
  let thinkingOpen = false;

  const closedThink = content.match(/^<think>([\s\S]*?)<\/think>([\s\S]*)$/);
  if (closedThink) {
    thought = closedThink[1].trim();
    body = closedThink[2].trim();
  } else if (content.startsWith("<think>")) {
    thought = content.slice(7).trim();
    body = "";
    thinkingOpen = true;
  }

  // Split body by fenced code blocks
  const segments = body.split(/(```[\s\S]*?```)/g);

  return (
    <div className="md">
      {thought && (
        <details className="think" open={thinkingOpen}>
          <summary>
            <ChevronRight size={13} className="chev" />
            <BrainCircuit size={13} />
            <span>{thinkingOpen ? "正在深度思考…" : "已深度思考"}</span>
          </summary>
          <div className="think__body">{thought}</div>
        </details>
      )}

      {segments.map((seg, i) => {
        if (seg.startsWith("```") && seg.endsWith("```")) {
          const firstNewline = seg.indexOf("\n");
          const lang = firstNewline > 3 ? seg.slice(3, firstNewline).trim() : "";
          const code = firstNewline > -1 ? seg.slice(firstNewline + 1, -3) : seg.slice(3, -3);
          return <CodeBlock key={i} lang={lang} code={code.replace(/\n$/, "")} />;
        }
        return <React.Fragment key={i}>{renderProse(seg)}</React.Fragment>;
      })}

      {streaming && <span className="caret" />}
    </div>
  );
};
