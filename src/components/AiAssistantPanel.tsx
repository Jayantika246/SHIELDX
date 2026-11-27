import React, { useState } from 'react';
import { Bot, Send, AlertCircle } from 'lucide-react';
import { shieldApi } from '../services/api';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  model?: string;
}

const QUICK_PROMPTS = [
  'Summarize active simulation activity and tracked object classifications.',
  'Explain all detected zigzag trajectories, direction changes, and confidence scores.',
  'Explain the highest anomaly scores and which kinematic features triggered them.',
  'Compare Kalman state-space forecasting vs ML sequence regression error.',
];

export const AiAssistantPanel: React.FC<{
  simulationId?: string;
  geminiConfigured: boolean;
  compact?: boolean;
}> = ({ simulationId, geminiConfigured, compact = false }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sendQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setErrorMsg(null);
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);
    try {
      const res = await shieldApi.askAssistant(trimmed, simulationId);
      if (!res.available || res.error) {
        setErrorMsg(res.error || 'Gemini intelligence service is unavailable.');
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: res.answer, model: res.model }]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reach assistant endpoint.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg flex flex-col">
      <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-[#1A294B]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bot className="w-4 h-4 text-[#22D3EE] shrink-0" />
          <h3 className="text-sm font-semibold text-slate-100 truncate">
            AI Trajectory Intelligence Assistant
          </h3>
        </div>
        <span className="text-xs font-mono text-slate-400 whitespace-nowrap shrink-0">
          {geminiConfigured ? '● Gemini Grounded' : '○ Local Mode Only'}
        </span>
      </div>

      <div className={`p-4 space-y-3 overflow-y-auto ${compact ? 'max-h-[260px]' : 'max-h-[380px]'}`}>
        {messages.length === 0 && !errorMsg && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400 leading-relaxed">
              Query real-time backend telemetry, zigzag motion classifications, Isolation Forest anomaly attributions,
              or Kalman vs ML forecasting errors. Outputs are strictly grounded in measured simulation data and never
              infer hostile intent.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendQuery(q)}
                  disabled={loading}
                  className="text-left p-2.5 text-xs text-slate-300 bg-[#050B18] border border-[#1A294B] hover:border-[#168BFF] rounded transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`p-3 rounded border text-xs leading-relaxed ${
              m.role === 'user'
                ? 'bg-[#168BFF]/10 border-[#168BFF]/30 text-slate-100 ml-6'
                : 'bg-[#050B18] border-[#1A294B] text-slate-200 mr-4'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1">
              <span>{m.role === 'user' ? 'Analyst Query' : 'SHIELD-X Analytical Summary'}</span>
              {m.model && <span>{m.model}</span>}
            </div>
            <div className="whitespace-pre-wrap">{m.text}</div>
          </div>
        ))}

        {loading && (
          <div className="p-3 rounded border border-[#1A294B] bg-[#050B18] text-xs font-mono text-slate-400">
            Analyzing simulation telemetry and ML outputs...
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuery(input);
        }}
        className="flex items-center gap-2 p-3 border-t border-[#1A294B] bg-[#081024]"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about SIM-003 zigzag motion, anomaly drivers, or forecast accuracy..."
          className="flex-1 bg-[#050B18] border border-[#1A294B] focus:border-[#168BFF] focus:outline-none rounded px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
        >
          <Send className="w-3.5 h-3.5" />
          Analyze
        </button>
      </form>
    </div>
  );
};
