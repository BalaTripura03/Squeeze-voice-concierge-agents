import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';

export type AgentVoiceStatus =
  | 'Ready'
  | 'Listening'
  | 'Processing'
  | 'Speaking'
  | 'Connection Error';

export interface VoiceBubbleMessage {
  role: 'user' | 'assistant';
  text: string;
  at?: string;
  metaNote?: string;
  citations?: Array<{ title: string; snippet: string }>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

interface Props {
  agentName: string;
  agentRoleLabel: string;
  introduction: string;
  openingGreeting: string;
  messages: VoiceBubbleMessage[];
  busy: boolean;
  placeholder: string;
  quickPrompts: Array<{ label: string; text: string }>;
  onSendMessage: (text: string) => Promise<string | void>;
  extraNotices?: React.ReactNode;
  headerRight?: React.ReactNode;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export const VoiceAgentStage: React.FC<Props> = ({
  agentName,
  agentRoleLabel,
  introduction,
  openingGreeting,
  messages,
  busy,
  placeholder,
  quickPrompts,
  onSendMessage,
  extraNotices,
  headerRight,
}) => {
  const [conversationActive, setConversationActive] = useState(false);
  const [status, setStatus] = useState<AgentVoiceStatus>('Ready');
  const [voiceReadout, setVoiceReadout] = useState(true);
  const [inputValue, setInputValue] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, interimTranscript]);

  useEffect(() => {
    if (busy) {
      setStatus('Processing');
    } else if (status === 'Processing') {
      setStatus('Ready');
    }
  }, [busy, status]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakText = (text: string) => {
    if (!voiceReadout || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setStatus('Ready');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const cleaned = text.replace(/\s+/g, ' ').trim();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.rate = 1.02;
      utterance.onstart = () => setStatus('Speaking');
      utterance.onend = () => setStatus('Ready');
      utterance.onerror = () => setStatus('Ready');
      window.speechSynthesis.speak(utterance);
    } catch {
      setStatus('Ready');
    }
  };

  const stopSpeechOutput = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (status === 'Speaking') {
      setStatus('Ready');
    }
  };

  const submitTurn = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setConnectionError(null);
    setStatus('Processing');
    try {
      const reply = await onSendMessage(trimmed);
      if (typeof reply === 'string' && reply.trim()) {
        speakText(reply);
      } else {
        setStatus('Ready');
      }
    } catch (err) {
      setStatus('Connection Error');
      setConnectionError(
        err instanceof Error
          ? `${err.message}. Check your session and click Retry.`
          : 'Unable to reach the assistant right now. Please try again.',
      );
    }
  };

  const startListening = () => {
    setConnectionError(null);
    stopSpeechOutput();
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setConversationActive(true);
      setStatus('Connection Error');
      setConnectionError(
        'Live browser microphone speech recognition is unavailable here. Please type your message below or test on Chrome/Edge with microphone permission.',
      );
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = true;
      recognitionRef.current = rec;

      rec.onstart = () => {
        setConversationActive(true);
        setStatus('Listening');
        setInterimTranscript('');
      };

      rec.onresult = (event) => {
        let finalText = '';
        let partialText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            finalText += `${text} `;
          } else {
            partialText += text;
          }
        }
        setInterimTranscript(partialText.trim());
        if (finalText.trim()) {
          setInterimTranscript('');
          void submitTurn(finalText.trim());
        }
      };

      rec.onerror = (event) => {
        const code = event.error ?? 'microphone_error';
        if (code === 'aborted') {
          setStatus('Ready');
          return;
        }
        setStatus('Connection Error');
        setConnectionError(
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'Microphone permission was declined. Allow microphone access or use the text box below.'
            : 'Could not capture audio clearly. Click Retry Microphone or type your message below.',
        );
      };

      rec.onend = () => {
        setInterimTranscript('');
        setStatus((prev) => (prev === 'Listening' ? 'Ready' : prev));
      };

      rec.start();
    } catch {
      setStatus('Connection Error');
      setConnectionError('Unable to start microphone input. Use the text input below or retry.');
    }
  };

  const handleStartConversation = () => {
    setConversationActive(true);
    setConnectionError(null);
    if (messages.length === 0) {
      speakText(openingGreeting);
    } else {
      startListening();
    }
  };

  const handleEndConversation = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    stopSpeechOutput();
    setConversationActive(false);
    setInterimTranscript('');
    setConnectionError(null);
    setStatus('Ready');
  };

  const handleMicToggle = () => {
    if (status === 'Listening') {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setStatus('Ready');
      return;
    }
    startListening();
  };

  const statusTextColor =
    status === 'Connection Error'
      ? 'text-[#991B1B]'
      : status === 'Listening' || status === 'Speaking'
        ? 'text-[#1B4332]'
        : status === 'Processing'
          ? 'text-[#92400E]'
          : 'text-[#475569]';

  return (
    <section className="flex flex-col rounded-xl border border-[#E2E8F0] bg-white">
      {/* Agent Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <span className="font-semibold text-[#1B4332]">{agentRoleLabel}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${statusTextColor}`} data-testid="voice-agent-status">
              {status}
            </span>
          </div>
          <h2 className="font-display mt-0.5 text-lg font-semibold text-[#0F172A]">{agentName}</h2>
          <p className="mt-0.5 text-sm text-[#475569]">{introduction}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {headerRight}
          <button
            type="button"
            onClick={() => {
              if (voiceReadout) stopSpeechOutput();
              setVoiceReadout((prev) => !prev);
            }}
            aria-label={voiceReadout ? 'Mute voice replies' : 'Enable voice replies'}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
          >
            {voiceReadout ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                <span>Voice On</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                <span>Muted</span>
              </>
            )}
          </button>

          {!conversationActive ? (
            <button
              type="button"
              onClick={handleStartConversation}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#143326]"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Start Conversation</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleEndConversation}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2 text-xs font-semibold text-[#991B1B] transition-colors hover:bg-[#FEE2E2]"
            >
              <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>End Conversation</span>
            </button>
          )}
        </div>
      </div>

      {/* Central Voice Console */}
      <div className="flex flex-col items-center justify-center border-b border-[#E2E8F0] bg-[#FAF9F5] px-6 py-5 text-center">
        <button
          type="button"
          onClick={handleMicToggle}
          disabled={busy}
          aria-label={status === 'Listening' ? 'Stop listening' : `Speak to ${agentName}`}
          className={`flex h-20 w-20 items-center justify-center rounded-full border-2 transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1B4332] active:scale-95 disabled:opacity-60 ${
            status === 'Listening'
              ? 'border-[#B48A3E] bg-[#1B4332] text-white shadow-md'
              : status === 'Connection Error'
                ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#1B4332] bg-white text-[#1B4332] hover:bg-[#1B4332] hover:text-white'
          }`}
        >
          {status === 'Listening' ? (
            <MicOff className="h-8 w-8" aria-hidden="true" />
          ) : (
            <Mic className="h-8 w-8" aria-hidden="true" />
          )}
        </button>

        <div className="mt-3 space-y-1">
          <div className={`text-sm font-semibold ${statusTextColor}`}>
            {status === 'Ready' && 'Tap the microphone to speak, or type below'}
            {status === 'Listening' && 'Listening… speak naturally now'}
            {status === 'Processing' && 'Processing your request…'}
            {status === 'Speaking' && `${agentName} is speaking…`}
            {status === 'Connection Error' && 'Microphone unavailable — text input ready'}
          </div>
          {interimTranscript && (
            <p className="text-xs italic text-[#475569]">“{interimTranscript}”</p>
          )}
        </div>

        {connectionError && (
          <div
            role="alert"
            className="mt-3 flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-left text-xs text-[#991B1B]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{connectionError}</span>
            </div>
            <button
              type="button"
              onClick={startListening}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#FCA5A5] bg-white px-2.5 py-1 font-medium text-[#991B1B] hover:bg-[#FEF2F2]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </div>

      {/* Conversation Bubbles */}
      <div className="max-h-[380px] min-h-[260px] flex-1 space-y-3 overflow-y-auto px-6 py-5">
        {messages.length === 0 && (
          <div className="mr-10 rounded-xl border border-[#E2E8F0] bg-[#FAF9F5] px-4 py-3 text-sm text-[#0F172A]">
            <div className="mb-1 text-xs font-semibold text-[#1B4332]">{agentName}</div>
            <p className="leading-relaxed">{openingGreeting}</p>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`rounded-xl px-4 py-3 text-sm ${
              msg.role === 'user'
                ? 'ml-12 bg-[#1B4332] text-white'
                : 'mr-10 border border-[#E2E8F0] bg-[#FAF9F5] text-[#0F172A]'
            }`}
          >
            <div
              className={`mb-1 flex items-center justify-between gap-2 text-xs font-semibold ${
                msg.role === 'user' ? 'text-[#CBD5E1]' : 'text-[#1B4332]'
              }`}
            >
              <span>{msg.role === 'user' ? 'You' : agentName}</span>
              {msg.at && (
                <span className="font-normal opacity-75">
                  {new Date(msg.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
            <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
            {msg.metaNote && (
              <div className="mt-2 border-t border-[#E2E8F0] pt-2 font-mono text-xs text-[#1B4332]">
                {msg.metaNote}
              </div>
            )}
            {msg.citations && msg.citations.length > 0 && (
              <div className="mt-2 border-t border-[#E2E8F0] pt-2 text-xs text-[#475569]">
                <span className="font-semibold text-[#0F172A]">Source Policy: </span>
                {msg.citations.map((c) => c.title).join(' · ')}
              </div>
            )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Extra Notices (e.g., Legal Flag / Youth Safety / Priority Confirmation) */}
      {extraNotices && (
        <div className="border-t border-[#E2E8F0] bg-[#FAF9F5] px-6 py-3">{extraNotices}</div>
      )}

      {/* Quick Prompts + Text Fallback Input */}
      <div className="border-t border-[#E2E8F0] bg-white px-6 py-4">
        {quickPrompts.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {quickPrompts.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={busy}
                onClick={() => void submitTurn(qp.text)}
                className="whitespace-nowrap rounded-md border border-[#E2E8F0] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:border-[#1B4332] hover:text-[#0F172A] disabled:opacity-50"
              >
                {qp.label}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = inputValue;
            setInputValue('');
            void submitTurn(val);
          }}
          className="flex gap-2.5"
        >
          <label htmlFor={`voice-text-input-${agentName}`} className="sr-only">
            Type a message to {agentName}
          </label>
          <input
            id={`voice-text-input-${agentName}`}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={placeholder}
            className="flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:border-[#1B4332] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          />
          <button
            type="submit"
            disabled={busy || !inputValue.trim()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#143326] disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </section>
  );
};
