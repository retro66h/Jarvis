import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Volume2,
  Loader2,
  Trash2,
  Phone,
  MessageSquare,
  Mail,
  MapPin,
  Share2,
  X,
  ExternalLink,
  AppWindow,
  Zap,
} from "lucide-react";
import type {
  AssistantState,
  PhoneActionCard,
  TranscriptMessage,
} from "../types/jarvis";

interface TranscriptPanelProps {
  messages: TranscriptMessage[];
  phoneActions: PhoneActionCard[];
  liveUserDraft: string;
  liveAssistantDraft: string;
  assistantState: AssistantState;
  replayingId: string | null;
  onSendCommand: (text: string) => void;
  onReplayMessage: (msg: TranscriptMessage) => void;
  onDismissAction: (id: string) => void;
  onClearHistory: () => void;
}

const QUICK_PROMPTS = [
  "Give me a live weather report for my current location.",
  "Give me a Stark-style status briefing on my device.",
  "Open Spotify and search for AC/DC.",
  "Open directions to the nearest coffee shop.",
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function ActionIcon({ kind }: { kind: PhoneActionCard["kind"] }) {
  if (kind === "call") return <Phone className="w-4 h-4 text-cyan-300" />;
  if (kind === "sms") return <MessageSquare className="w-4 h-4 text-cyan-300" />;
  if (kind === "email") return <Mail className="w-4 h-4 text-cyan-300" />;
  if (kind === "maps") return <MapPin className="w-4 h-4 text-cyan-300" />;
  if (kind === "app") return <AppWindow className="w-4 h-4 text-cyan-300" />;
  if (kind === "shortcut") return <Zap className="w-4 h-4 text-amber-300" />;
  return <Share2 className="w-4 h-4 text-cyan-300" />;
}

export const TranscriptPanel: React.FC<TranscriptPanelProps> = ({
  messages,
  phoneActions,
  liveUserDraft,
  liveAssistantDraft,
  assistantState,
  replayingId,
  onSendCommand,
  onReplayMessage,
  onDismissAction,
  onClearHistory,
}) => {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, liveUserDraft, liveAssistantDraft, phoneActions]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    onSendCommand(trimmed);
    setInput("");
  };

  const hasContent =
    messages.length > 0 ||
    phoneActions.length > 0 ||
    Boolean(liveUserDraft.trim()) ||
    Boolean(liveAssistantDraft.trim());

  return (
    <section
      aria-label="Conversation transcript and phone actions"
      className="flex flex-col h-full min-h-[420px] bg-[#0B111C]/90 border border-slate-800/90 rounded-xl overflow-hidden"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Transcript &amp; Phone Actions
          </h2>
          <span aria-hidden="true" className="text-slate-600 text-xs">
            ·
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {messages.length} {messages.length === 1 ? "turn" : "turns"}
          </span>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* Phone Action Cards Tray (One-tap Call, SMS, Email, Maps) */}
      {phoneActions.length > 0 && (
        <div className="px-4 py-3 border-b border-slate-800/80 bg-[#080E18] space-y-2">
          {phoneActions.map((action) => (
            <div
              key={action.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-cyan-500/35 bg-cyan-950/20"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-400/25 flex items-center justify-center shrink-0">
                  <ActionIcon kind={action.kind} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">
                    {action.title}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    {action.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {action.secondaryHref && (
                  <a
                    href={action.secondaryHref}
                    className="min-h-[40px] inline-flex items-center px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 text-slate-200 text-xs font-medium hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    {action.secondaryLabel || "App"}
                  </a>
                )}
                {action.href && (
                  <a
                    href={action.href}
                    target={
                      action.kind === "maps" || action.href.startsWith("http")
                        ? "_blank"
                        : undefined
                    }
                    rel={
                      action.kind === "maps" || action.href.startsWith("http")
                        ? "noopener noreferrer"
                        : undefined
                    }
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 transition-colors whitespace-nowrap"
                  >
                    <span>{action.kind === "app" ? "Launch" : "Open"}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onDismissAction(action.id)}
                  aria-label="Dismiss phone action"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto hud-scroll px-5 py-4 space-y-5"
      >
        {!hasContent ? (
          <div className="h-full flex flex-col justify-center py-6 space-y-6">
            <div className="space-y-2">
              <p className="font-display text-base font-medium text-slate-100">
                Ready for voice, camera, or phone commands
              </p>
              <p className="text-sm text-slate-400 leading-relaxed max-w-md">
                Tap the glowing microphone core or say &ldquo;Hey Jarvis&rdquo; to speak. Ask J.A.R.V.I.S. to check your phone telemetry, open maps, prepare a call or text, or inspect what your camera sees.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSendCommand(prompt)}
                  className="min-h-[44px] text-left px-4 py-2.5 rounded-lg border border-slate-800 bg-[#0F1726]/70 text-sm text-slate-300 hover:text-cyan-200 hover:border-cyan-400/40 hover:bg-cyan-950/25 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isAssistant = msg.role === "assistant";
              const isReplaying = replayingId === msg.id;
              return (
                <article
                  key={msg.id}
                  className="pb-4 border-b border-slate-800/60 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-display font-semibold tracking-wide ${
                          isAssistant ? "text-cyan-300" : "text-slate-300"
                        }`}
                      >
                        {isAssistant ? "J.A.R.V.I.S." : "You"}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatTime(msg.timestamp)}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="text-slate-500">
                        {msg.source === "voice" ? "Voice" : "Text"}
                      </span>
                    </div>

                    {isAssistant && (
                      <button
                        type="button"
                        onClick={() => onReplayMessage(msg)}
                        disabled={isReplaying}
                        aria-label="Replay spoken response"
                        className="min-h-[36px] inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300 disabled:opacity-50 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                      >
                        {isReplaying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>{isReplaying ? "Speaking" : "Replay"}</span>
                      </button>
                    )}
                  </div>

                  <p className="text-sm sm:text-[15px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </article>
              );
            })}

            {liveUserDraft.trim() && (
              <article className="pb-4 border-b border-slate-800/60">
                <div className="flex items-center gap-2 text-xs mb-1.5">
                  <span className="font-display font-semibold text-slate-300">
                    You
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-cyan-400/80">Live transcription</span>
                </div>
                <p className="text-sm sm:text-[15px] leading-relaxed text-slate-300 italic">
                  {liveUserDraft}
                </p>
              </article>
            )}

            {liveAssistantDraft.trim() && (
              <article>
                <div className="flex items-center gap-2 text-xs mb-1.5">
                  <span className="font-display font-semibold text-cyan-300">
                    J.A.R.V.I.S.
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-sky-400">Speaking</span>
                </div>
                <p className="text-sm sm:text-[15px] leading-relaxed text-slate-100">
                  {liveAssistantDraft}
                </p>
              </article>
            )}
          </>
        )}
      </div>

      {/* Text Command Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="p-3.5 border-t border-slate-800/80 bg-[#080D16] flex items-center gap-2.5"
      >
        <label htmlFor="jarvis-command-input" className="sr-only">
          Type a command for J.A.R.V.I.S.
        </label>
        <input
          id="jarvis-command-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask J.A.R.V.I.S. or command your phone..."
          disabled={assistantState === "thinking"}
          className="flex-1 min-w-0 min-h-[44px] bg-[#0F1726] border border-slate-800 rounded-lg px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 transition-colors"
        />
        <button
          type="submit"
          disabled={!input.trim() || assistantState === "thinking"}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-medium text-xs hover:bg-cyan-400 disabled:opacity-40 disabled:hover:bg-cyan-500 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          {assistantState === "thinking" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>Send</span>
        </button>
      </form>
    </section>
  );
};
