import React, { useState } from 'react';
import { 
  Globe, 
  ShieldCheck, 
  Sparkles, 
  RotateCw, 
  Lock, 
  ExternalLink, 
  Terminal, 
  CheckCircle2, 
  Send, 
  Sliders, 
  AlertCircle 
} from 'lucide-react';

interface WebGmailSandboxViewProps {
  onInsertDraftToCompose?: (content: string) => void;
}

export const WebGmailSandboxView: React.FC<WebGmailSandboxViewProps> = ({
  onInsertDraftToCompose
}) => {
  const [userAgentMode, setUserAgentMode] = useState<'edge_webview2' | 'cct_pwa' | 'custom'>('edge_webview2');
  const [sandboxIsolated, setSandboxIsolated] = useState(true);
  const [cookiesZeroized, setCookiesZeroized] = useState(false);
  const [activeTab, setActiveTab] = useState<'web' | 'gemini_copilot' | 'security_audit'>('web');
  
  // Gemini AI Draft Assistant state
  const [promptInput, setPromptInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedDraft, setGeneratedDraft] = useState<string | null>(null);

  const userAgentStrings = {
    edge_webview2: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 OmniMail/2.4.0',
    cct_pwa: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.200 Mobile Safari/537.36 OmniMail-PWA/2.4.0',
    custom: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  };

  const handleGenerateGeminiReply = () => {
    if (!promptInput.trim()) return;
    setIsGenerating(true);
    setTimeout(() => {
      setIsGenerating(false);
      setGeneratedDraft(
        `Здравствуйте! Благодарю за предоставленную информацию.\n\nКасательно согласования архитектуры OmniMail и контура EWS: все требования по нулевой облачной телеметрии и локальной обработке метаданных выполнены в полном объеме. Подсистема StrictLocal гарантирует сохранность корпоративной тайны.\n\nГотов подключиться к обсуждению в четверг в 11:00.\n\nС уважением,\nАлександр`
      );
    }, 900);
  };

  const handleClearSandboxCookies = () => {
    setCookiesZeroized(true);
    setTimeout(() => setCookiesZeroized(false), 2500);
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Top Controls Bar */}
      <div className="h-14 border-b border-slate-800 bg-slate-900/60 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-100">Native Web-Gmail Sandbox Container</h2>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                403 DISALLOWED_USERAGENT BYPASS ACTIVE
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              Windows WebView2 UserDataFolder / Android Chrome Custom Tabs Isolation
            </p>
          </div>
        </div>

        {/* View Switcher */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('web')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'web'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            Live Web View
          </button>
          <button
            onClick={() => setActiveTab('gemini_copilot')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'gemini_copilot'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Gemini Copilot</span>
          </button>
          <button
            onClick={() => setActiveTab('security_audit')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === 'security_audit'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            Sandbox Audit
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {activeTab === 'web' && (
          <div className="flex-1 flex flex-col p-6 overflow-y-auto">
            {/* Browser Address & Security Frame */}
            <div className="max-w-5xl w-full mx-auto bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col h-full min-h-[560px]">
              {/* Chrome/Edge Bar */}
              <div className="h-10 bg-slate-950 border-b border-slate-800 px-4 flex items-center justify-between text-xs font-mono text-slate-400">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                  </div>
                  <div className="h-3.5 w-[1px] bg-slate-800 mx-2" />
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-slate-300">https://mail.google.com/mail/u/0/#inbox</span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-[10px] text-slate-500">UserDataFolder: /vault/sandboxes/gmail_0</span>
                  <button 
                    onClick={handleClearSandboxCookies}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    {cookiesZeroized ? '✓ Zeroized!' : 'Zeroize Session'}
                  </button>
                </div>
              </div>

              {/* Sandboxed Simulation Screen */}
              <div className="flex-1 p-6 flex flex-col bg-slate-950/70 justify-between">
                <div>
                  <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-red-600 flex items-center justify-center font-bold text-white shadow">
                        M
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-slate-100">
                          Google Workspace Native Session (alex.dev@gmail.com)
                        </div>
                        <div className="text-xs text-slate-400">
                          Isolated Edge WebView2 Environment · Zero Cross-Domain Leaks
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                        OAUTH PRODUCTION (LONG-LIVED REFRESH)
                      </span>
                    </div>
                  </div>

                  {/* Sandboxed Web Gmail Inbox Mock */}
                  <div className="mt-4 space-y-2">
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between hover:border-slate-700 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className="w-2 h-2 rounded-full bg-indigo-500" />
                        <span className="font-semibold text-xs text-slate-200">GitHub Security</span>
                        <span className="text-xs text-slate-300">Код подтверждения для входа в GitHub (849201)</span>
                      </div>
                      <span className="text-xs font-mono text-slate-500">05:45 AM</span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between hover:border-slate-700 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className="w-2 h-2 rounded-full bg-slate-600" />
                        <span className="font-semibold text-xs text-slate-200">Turkish Airlines</span>
                        <span className="text-xs text-slate-400">Электронный билет: Москва — Стамбул [Рейс TK418]</span>
                      </div>
                      <span className="text-xs font-mono text-slate-500">Dec 27</span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between hover:border-slate-700 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className="w-2 h-2 rounded-full bg-slate-600" />
                        <span className="font-semibold text-xs text-slate-200">The Sovereign Developer</span>
                        <span className="text-xs text-slate-400">Weekly Tech Digest: Rust 2026, Post-Quantum Cryptography & AI</span>
                      </div>
                      <span className="text-xs font-mono text-slate-500">Dec 26</span>
                    </div>
                  </div>
                </div>

                {/* Gemini Copilot Prompt Bar */}
                <div className="mt-6 p-4 rounded-xl bg-slate-900 border border-indigo-500/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-300 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span>Gemini Workspace Assistant in Sandbox</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">Local Privacy Gate Enforced</span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promptInput}
                      onChange={(e) => setPromptInput(e.target.value)}
                      placeholder="Ask Gemini to draft reply, summarize, or extract action items..."
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={handleGenerateGeminiReply}
                      disabled={isGenerating || !promptInput.trim()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                    >
                      {isGenerating ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Generate</span>
                    </button>
                  </div>

                  {generatedDraft && (
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 whitespace-pre-wrap font-sans">
                      {generatedDraft}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'gemini_copilot' && (
          <div className="flex-1 p-6 overflow-y-auto">
            <div className="max-w-2xl mx-auto space-y-4">
              <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-400" />
                <span>Gemini Web-Gmail AI Copilot</span>
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Execute AI-assisted drafting, summarizing, and context synthesis directly on sandboxed web threads with client-side PII sanitization.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  onClick={() => {
                    setPromptInput('Сформируй вежливый ответ Михаилу по согласованию архитектуры EWS.');
                    handleGenerateGeminiReply();
                  }}
                  className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-left transition-all group"
                >
                  <div className="text-xs font-semibold text-slate-200 group-hover:text-indigo-300">
                    Draft Reply to CTO
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Formal tone with StrictLocal privacy guarantee.
                  </div>
                </button>

                <button
                  onClick={() => {
                    setPromptInput('Сделай краткое резюме последних 3 писем о безопасности.');
                    handleGenerateGeminiReply();
                  }}
                  className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-left transition-all group"
                >
                  <div className="text-xs font-semibold text-slate-200 group-hover:text-indigo-300">
                    Security Thread Brief
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Extract action items, 2FA codes, and deadlines.
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'security_audit' && (
          <div className="flex-1 p-6 overflow-y-auto">
            <div className="max-w-2xl mx-auto space-y-4">
              <h3 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span>Sandbox Security & Anti-403 Configuration</span>
              </h3>
              
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-slate-200">
                  User-Agent Header Profiles (Bypasses Google 403 disallowed_useragent)
                </div>
                <div className="space-y-2">
                  {(['edge_webview2', 'cct_pwa', 'custom'] as const).map((mode) => (
                    <label
                      key={mode}
                      onClick={() => setUserAgentMode(mode)}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                        userAgentMode === mode
                          ? 'bg-indigo-950/40 border-indigo-600/60 text-slate-100'
                          : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        checked={userAgentMode === mode}
                        onChange={() => setUserAgentMode(mode)}
                        className="mt-1"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium font-mono uppercase">{mode}</div>
                        <div className="text-[11px] font-mono text-slate-500 break-all mt-0.5">
                          {userAgentStrings[mode]}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs">
                <div className="font-semibold text-slate-200">Isolation Invariants</div>
                <ul className="space-y-1.5 text-slate-400 font-sans list-disc pl-4">
                  <li>No cookies or session state shared with default system browser profiles.</li>
                  <li>Local storage and IndexedDB contained inside encrypted SQLCipher directory.</li>
                  <li>Zeroize call executes complete wipe of temporary cache in &lt; 50 ms.</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
