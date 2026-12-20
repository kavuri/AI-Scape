'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type {
  AuthenticatedUser,
  WhatsAppMessageRecord,
  WhatsAppStatusInfo,
  WhatsAppTemplateType,
} from '@/lib/types';

interface WhatsAppHubModalProps {
  user: AuthenticatedUser;
  onClose: () => void;
  onMessageSent?: (message: WhatsAppMessageRecord) => void;
}

const TEMPLATE_OPTIONS: Array<{ id: WhatsAppTemplateType | ''; label: string }> = [
  { id: '', label: 'Custom text message' },
  { id: 'welcome_message', label: 'Welcome onboarding message' },
  { id: 'order_confirmation', label: 'Work order confirmation' },
  { id: 'invoice_delivery', label: 'Invoice delivery notice' },
  { id: 'site_visit_update', label: 'Site visit status update' },
];

export function WhatsAppHubModal({
  user,
  onClose,
  onMessageSent,
}: WhatsAppHubModalProps) {
  const [messages, setMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [statusInfo, setStatusInfo] = useState<WhatsAppStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [recipientPhone, setRecipientPhone] = useState(user.phone);
  const [recipientName, setRecipientName] = useState(user.name);
  const [templateName, setTemplateName] = useState<WhatsAppTemplateType | ''>(
    'general_update'
  );
  const [messageText, setMessageText] = useState('');
  const [orderId, setOrderId] = useState('');

  const canMessageOthers = user.role === 'owner' || user.role === 'gardener';

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/whatsapp/messages', {
        credentials: 'include',
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: WhatsAppMessageRecord[];
        status?: WhatsAppStatusInfo;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not load WhatsApp communication logs.');
        return;
      }
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      if (data.status) setStatusInfo(data.status);
    } catch {
      setError('Network error loading WhatsApp history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSending(true);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({
          phone: canMessageOthers ? recipientPhone : user.phone,
          recipientName: canMessageOthers ? recipientName : user.name,
          templateName: templateName || undefined,
          message: messageText.trim(),
          orderId: orderId.trim() || undefined,
          invoiceEmail: user.email || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: WhatsAppMessageRecord;
        status?: WhatsAppStatusInfo;
        error?: string;
      };

      if (!res.ok && !data.message) {
        setError(data.error || 'Failed to send WhatsApp message.');
        return;
      }

      if (data.status) setStatusInfo(data.status);
      if (data.message) {
        setMessages((prev) => [data.message!, ...prev]);
        onMessageSent?.(data.message);
      }
      setMessageText('');
    } catch {
      setError('Network error while sending WhatsApp message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="whatsapp-hub-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD4] bg-white px-6 py-4">
          <div className="space-y-1">
            <h2
              id="whatsapp-hub-title"
              className="flex items-center gap-2 font-display text-xl font-medium text-[#181C18]"
            >
              <MessageCircle className="h-5 w-5 text-[#1B3B2B]" />
              <span>WhatsApp Communication Hub</span>
            </h2>
            <p className="text-xs text-[#5B635C]">
              {statusInfo?.mode === 'live'
                ? `Live Meta WhatsApp Cloud API (${statusInfo.apiVersion}) · Webhook ${statusInfo.webhookConfigured ? 'configured' : 'pending'}`
                : 'Sandbox mode · Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID for live delivery'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="iconSm"
              variant="ghost"
              onClick={() => void loadMessages()}
              aria-label="Refresh WhatsApp log"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close WhatsApp hub"
              className="rounded-lg p-1.5 text-[#6B746C] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid flex-1 min-h-0 overflow-y-auto md:grid-cols-[310px_minmax(0,1fr)] divide-y md:divide-y-0 md:divide-x divide-[#E4DFD4]">
          {/* Composer */}
          <form onSubmit={handleSend} className="space-y-3.5 bg-white p-5">
            <h3 className="text-xs font-semibold text-[#181C18]">
              Send WhatsApp Message
            </h3>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-900">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="wa-phone"
                className="block text-[11px] font-medium text-[#4A534B]"
              >
                Recipient Phone
              </label>
              <Input
                id="wa-phone"
                type="tel"
                disabled={!canMessageOthers}
                value={canMessageOthers ? recipientPhone : user.phone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                className="h-9 text-xs font-mono-tabular"
              />
            </div>

            {canMessageOthers && (
              <div className="space-y-1">
                <label
                  htmlFor="wa-name"
                  className="block text-[11px] font-medium text-[#4A534B]"
                >
                  Recipient Name
                </label>
                <Input
                  id="wa-name"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="wa-template"
                className="block text-[11px] font-medium text-[#4A534B]"
              >
                Message Type
              </label>
              <select
                id="wa-template"
                value={templateName}
                onChange={(e) =>
                  setTemplateName(e.target.value as WhatsAppTemplateType | '')
                }
                className="h-9 w-full rounded-lg border border-[#DCD7CC] bg-white px-2.5 text-xs text-[#181C18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B3B2B]/30"
              >
                {TEMPLATE_OPTIONS.map((opt) => (
                  <option key={opt.id || 'custom'} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wa-order-id"
                className="block text-[11px] font-medium text-[#4A534B]"
              >
                Work Order ID (optional)
              </label>
              <Input
                id="wa-order-id"
                type="text"
                placeholder="WO-2026-1024"
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                className="h-9 text-xs font-mono-tabular"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wa-message"
                className="block text-[11px] font-medium text-[#4A534B]"
              >
                {templateName ? 'Custom Note (optional)' : 'Message Body'}
              </label>
              <Textarea
                id="wa-message"
                rows={3}
                placeholder={
                  templateName
                    ? 'Add extra details for this update…'
                    : 'Type your WhatsApp message…'
                }
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="text-xs"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={sending || (!templateName && !messageText.trim())}
              className="w-full"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Send via WhatsApp</span>
            </Button>

            {statusInfo?.mode === 'sandbox' && (
              <p className="text-[11px] leading-relaxed text-[#6B746C]">
                Webhook endpoint:{' '}
                <code className="font-mono text-[#181C18]">
                  /api/whatsapp/webhook
                </code>
                . Messages sent in sandbox mode include an instant WhatsApp link to test delivery on your device.
              </p>
            )}
          </form>

          {/* Message History */}
          <div className="flex flex-col min-h-[260px] p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-[#5B635C]">
              <span className="font-semibold text-[#181C18]">
                Recent Messages ({messages.length})
              </span>
              <span className="capitalize">{user.role} view</span>
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center py-12 text-xs text-[#6B746C]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading WhatsApp messages…
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#D8D1C4] bg-white/70 px-6 py-10 text-center">
                <MessageCircle className="mb-2 h-6 w-6 text-[#8C948D]" />
                <p className="text-xs font-medium text-[#2E362F]">
                  No WhatsApp messages yet
                </p>
                <p className="mt-1 max-w-xs text-[11px] text-[#6B746C]">
                  Send a test update from the left panel or book a landscaping order to see confirmations logged here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 overflow-y-auto pr-1">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-xl border border-[#E4DFD4] bg-white px-3.5 py-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                      <span className="font-semibold text-[#181C18]">
                        {msg.recipientName}{' '}
                        <span className="font-mono-tabular font-normal text-[#5B635C]">
                          · {msg.phone}
                        </span>
                      </span>
                      <span className="capitalize">
                        {msg.direction} · {msg.status}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#2E362F]">
                      {msg.body}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#6B746C]">
                      <span>
                        {new Date(msg.createdAt).toLocaleString()}
                        {msg.relatedOrderId ? ` · ${msg.relatedOrderId}` : ''}
                      </span>
                      {msg.waMeLink && (
                        <a
                          href={msg.waMeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#1B3B2B] hover:underline"
                        >
                          <span>Open in WhatsApp</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    {msg.error && (
                      <p className="text-[11px] text-red-700">{msg.error}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
