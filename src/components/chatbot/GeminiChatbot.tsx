import React, { useState } from 'react';
import { Bot, Compass, Send, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { DashboardTabId } from '../../types/medvault';
import { apiFetch } from '../../utils/api';
import { isTabAllowedForRole } from '../../utils/navigationRegistry';

interface ChatEntry {
  id: string;
  role: 'user' | 'bot';
  text: string;
  navTab?: string | null;
  navLabel?: string | null;
  requiresAuth?: boolean;
}

interface GeminiChatbotProps {
  onNavigateTab?: (tab: DashboardTabId) => void;
  onRequestAuth?: () => void;
}

export function GeminiChatbot({ onNavigateTab, onRequestAuth }: GeminiChatbotProps) {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sessionUid] = useState(() => `sess-${Math.random().toString(36).slice(2, 10)}`);
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'bot',
      text:
        lang === 'ta'
          ? 'வணக்கம்! நான் MedVault AI உதவியாளர். பொதுவான சுகாதாரத் தகவல்கள் அல்லது போர்ட்டல் வழிசெலுத்தலுக்குக் கேளுங்கள்.'
          : lang === 'hi'
            ? 'नमस्ते! मैं MedVault AI सहायक हूँ। सामान्य स्वास्थ्य जानकारी या पोर्टल नेविगेशन के लिए पूछें।'
            : 'Hello! I am the MedVault Public Health & Portal Navigator. Ask general health questions or say "Open my appointments" or "Open GeoCare map".',
    },
  ]);

  async function handleSend(e?: React.FormEvent, preset?: string) {
    if (e) e.preventDefault();
    const text = (preset ?? input).trim();
    if (!text || sending) return;

    const userEntry: ChatEntry = { id: `u-${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userEntry]);
    if (!preset) setInput('');
    setSending(true);

    try {
      const data = await apiFetch<{
        reply: string;
        navigationTab?: string | null;
        navigationLabel?: string | null;
        requiresAuthForNav?: boolean;
      }>('/api/chatbot/message', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          lang,
          session_uid: sessionUid,
          history: messages.slice(-4).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text })),
        }),
      });

      let allowedNavTab: string | null = data.navigationTab || null;
      if (allowedNavTab && user) {
        if (!isTabAllowedForRole(user.role, allowedNavTab as DashboardTabId)) {
          allowedNavTab = null;
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: 'bot',
          text: data.reply,
          navTab: allowedNavTab,
          navLabel: data.navigationLabel,
          requiresAuth: Boolean(data.requiresAuthForNav),
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'bot',
          text: err?.message || 'Unable to reach assistant right now.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 no-print sm:bottom-5 sm:right-5">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('chatbot.title')}
          className="flex items-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:px-4 sm:py-3 sm:text-sm"
        >
          <Bot className="h-4 w-4 sm:h-5 sm:w-5" />
          <span className="whitespace-nowrap sm:hidden">AI Assistant</span>
          <span className="hidden whitespace-nowrap sm:inline">{t('chatbot.title')}</span>
        </button>
      ) : (
        <section
          aria-label={t('chatbot.title')}
          className="flex h-[500px] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">{t('chatbot.title')}</h2>
              <p className="truncate text-xs text-slate-300">{t('chatbot.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close AI Assistant"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="border-b border-slate-100 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-900">
            {t('chatbot.disclaimer')}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-line ${
                    m.role === 'user'
                      ? 'bg-teal-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {m.text}
                </div>
                {m.role === 'bot' && m.navTab && (
                  <div className="mt-1.5">
                    {user && onNavigateTab ? (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab(m.navTab as DashboardTabId);
                          setOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                      >
                        <Compass className="h-3.5 w-3.5" />
                        <span>Open {m.navLabel || m.navTab}</span>
                      </button>
                    ) : m.requiresAuth && onRequestAuth ? (
                      <button
                        type="button"
                        onClick={() => {
                          onRequestAuth();
                          setOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <span>Sign in to open {m.navLabel || m.navTab}</span>
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
            {sending && <div className="text-xs text-slate-500">{t('common.loading')}</div>}
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-slate-100 bg-white px-3 pt-2">
            <button
              type="button"
              onClick={() => handleSend(undefined, 'Open GeoCare map')}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              GeoCare Map
            </button>
            <button
              type="button"
              onClick={() => handleSend(undefined, 'Open my appointments')}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Appointments
            </button>
            <button
              type="button"
              onClick={() => handleSend(undefined, 'What is an MRI scan?')}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Explain MRI
            </button>
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-100 bg-white p-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('chatbot.placeholder')}
              aria-label={t('chatbot.placeholder')}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label={t('chatbot.send')}
              className="inline-flex items-center justify-center rounded-lg bg-teal-700 p-2 text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
