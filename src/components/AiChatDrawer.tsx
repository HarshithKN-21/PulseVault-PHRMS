import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Send, X, Trash2, Bot, User, AlertTriangle } from "lucide-react";
import { streamAiChat } from "../lib/api";
import { ASSETS, type Role } from "../lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  isError?: boolean;
}

interface AiChatProps {
  userName: string;
  userRole: Role;
  mode: "panel" | "page";
  onClose?: () => void;
}

const STARTER_PROMPTS: Record<Role, string[]> = {
  ADMIN: [
    "Summarize our PHRMS security controls and SHA-256 audit chain.",
    "Give me a pre-audit checklist for access control and break-glass reviews.",
    "When should an Admin close a Break-Glass emergency review?",
  ],
  DOCTOR: [
    "What antibiotic alternatives avoid cross-reactivity with severe Penicillin allergy?",
    "List normal adult reference ranges for BP, pulse, SpO2, and temperature.",
    "How does the non-skippable allergy override gate protect clinical visits?",
  ],
  NURSE_LAB_TECH: [
    "Which file signatures does the Lab Report Vault accept and reject?",
    "Explain key CBC metrics like Hemoglobin, WBC, Platelets, and ESR.",
    "What makes AES-256-GCM envelope encryption safer for lab PDFs?",
  ],
  RECEPTIONIST: [
    "How does PulseVault detect duplicate patients during registration?",
    "Explain the 24-hour appointment reminder sweep and double-booking lock.",
    "What patient details are mandatory under DPDP Act 2023 consent?",
  ],
  PATIENT: [
    "What questions should I ask my doctor about a newly prescribed medicine?",
    "How do I understand my blood pressure and SpO2 readings?",
    "How is my personal health data protected in PulseVault?",
  ],
};

function renderFormattedText(text: string): ReactNode[] {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const content = isBullet ? trimmed.replace(/^[-*•]\s+/, "") : trimmed;
    const isHeading = /^#{1,3}\s+/.test(trimmed);
    const cleanHeading = isHeading ? trimmed.replace(/^#{1,3}\s+/, "") : content;

    const parts = cleanHeading.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, idx) => {
      if (seg.startsWith("**") && seg.endsWith("**")) {
        return (
          <strong key={idx} className="font-semibold text-[#0F1D21] dark:text-white">
            {seg.slice(2, -2)}
          </strong>
        );
      }
      if (seg.startsWith("`") && seg.endsWith("`")) {
        return (
          <code
            key={idx}
            className="font-mono text-[12px] px-1.5 py-0.5 bg-[#EEF2F3] dark:bg-[#13262B] text-[#0B5E56] dark:text-[#5EEAD4] rounded"
          >
            {seg.slice(1, -1)}
          </code>
        );
      }
      return <span key={idx}>{seg}</span>;
    });

    if (isHeading) {
      return (
        <p key={i} className="font-display font-semibold text-[#0F1D21] dark:text-white mt-2 mb-1">
          {parts}
        </p>
      );
    }
    if (isBullet) {
      return (
        <div key={i} className="flex items-start gap-2 pl-1 my-0.5">
          <span className="text-[#0B5E56] dark:text-[#2DD4BF] mt-0.5 font-bold">·</span>
          <span className="flex-1">{parts}</span>
        </div>
      );
    }
    return (
      <p key={i} className="my-0.5 leading-relaxed">
        {parts}
      </p>
    );
  });
}

export default function AiChatDrawer({ userName, userRole, mode, onClose }: AiChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: `Hello **${userName}**. I am your PulseVault AI assistant.\nI can help with drug-allergy cross-reactivity guidance, adult vital reference ranges, clinical workflows, DPDP Act 2023 compliance, and administration checklists.\n- Clinical note: always verify final diagnosis and prescribing decisions with a licensed physician.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || streaming) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: clean };
    const botId = `a-${Date.now() + 1}`;
    const placeholder: ChatMessage = { id: botId, role: "assistant", text: "" };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholder]);
    setInput("");
    setStreaming(true);

    try {
      await streamAiChat(
        nextHistory.map((m) => ({ role: m.role, text: m.text })),
        (delta) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, text: m.text + delta } : m))
          );
        }
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId && !m.text.trim()
            ? { ...m, text: "I could not generate a response for that prompt. Try rephrasing." }
            : m
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach PulseVault AI.";
      setMessages((prev) =>
        prev.map((m) => (m.id === botId ? { ...m, text: msg, isError: true } : m))
      );
    } finally {
      setStreaming(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const resetChat = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: "assistant",
        text: `Conversation cleared. How can I assist you next, **${userName}**?`,
      },
    ]);
  };

  const prompts = STARTER_PROMPTS[userRole] || STARTER_PROMPTS.ADMIN;

  const content = (
    <div
      className={`flex flex-col bg-white dark:bg-[#0C1619] ${
        mode === "page"
          ? "h-[calc(100vh-148px)] min-h-[560px] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden"
          : "h-full"
      }`}
    >
      {/* Header featuring sculptural AI Core visual */}
      <div className="px-5 py-4 border-b border-[#E9EEF0] dark:border-[#1A2B2F] flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#091215]">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={ASSETS.aiCore}
            alt="PulseVault AI Core"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover border border-[#14B8A6]/30 shrink-0"
          />
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-[#0F1D21] dark:text-white truncate">
              PulseVault AI Assistant
            </h3>
            <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] truncate">
              Gemini Streaming · {userRole.replace("_", " ")} Context
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={resetChat}
            title="Clear chat"
            className="p-2 text-[#64767C] dark:text-[#8BA3A9] hover:text-[#0F1D21] dark:hover:text-white hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          {mode === "panel" && onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close assistant"
              className="p-2 text-[#64767C] dark:text-[#8BA3A9] hover:text-[#0F1D21] dark:hover:text-white hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-[#F4F7F8]/70 dark:bg-[#070E10]/80">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {m.role === "assistant" && (
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                  m.isError
                    ? "bg-[#FEF2F2] dark:bg-[#2A1012] text-[#B91C1C] dark:text-[#FCA5A5]"
                    : "bg-[#0B5E56] dark:bg-[#14B8A6] text-white dark:text-[#051412]"
                }`}
              >
                {m.isError ? <AlertTriangle className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>
            )}
            <div
              className={`max-w-[85%] rounded-xl px-4 py-3 text-sm ${
                m.role === "user"
                  ? "bg-[#0B5E56] dark:bg-[#14B8A6] text-white dark:text-[#051412] font-medium"
                  : m.isError
                  ? "bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5]"
                  : "bg-white dark:bg-[#0F1B1F] border border-[#DDE3E6] dark:border-[#1E3338] text-[#2A3B41] dark:text-[#DCE8EB]"
              }`}
            >
              {m.role === "user" ? (
                <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
              ) : m.text ? (
                <div>{renderFormattedText(m.text)}</div>
              ) : (
                <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] italic">Thinking...</p>
              )}
            </div>
            {m.role === "user" && (
              <div className="w-7 h-7 rounded-lg bg-[#E6ECEE] dark:bg-[#16272C] text-[#43555B] dark:text-[#9BB0B6] flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Quick Suggestions */}
      {messages.length <= 2 && (
        <div className="px-5 pt-3 pb-2 border-t border-[#E9EEF0] dark:border-[#1A2B2F] bg-white dark:bg-[#0C1619]">
          <p className="text-[11px] font-medium text-[#64767C] dark:text-[#8BA3A9] mb-2">
            Suggested prompts
          </p>
          <div className="flex flex-wrap gap-1.5">
            {prompts.map((p) => (
              <button
                key={p}
                type="button"
                disabled={streaming}
                onClick={() => void sendMessage(p)}
                className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-[#F4F7F8] dark:bg-[#111F23] hover:bg-[#E6F2F0] dark:hover:bg-[#173032] hover:text-[#0B5E56] dark:hover:text-[#5EEAD4] border border-[#DDE3E6] dark:border-[#1E3338] text-[#43555B] dark:text-[#B3C5CA] transition-colors cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F] bg-white dark:bg-[#0C1619] shrink-0 flex items-center gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={streaming}
          placeholder="Ask about drug allergies, vitals, compliance, or workflows..."
          className="flex-1 px-3.5 py-2.5 text-sm bg-[#F4F7F8] dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );

  if (mode === "page") return content;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#050B0D]/55 backdrop-blur-sm">
      <div className="w-full max-w-[460px] h-full bg-white dark:bg-[#0C1619] shadow-2xl border-l border-[#DDE3E6] dark:border-[#1A2B2F] animate-panel">
        {content}
      </div>
    </div>
  );
}
