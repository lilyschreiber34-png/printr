'use client';

// The conversation of an order, saved with it: the buyer and the maker, with
// photos and files. While it is on screen it keeps asking for what is newer,
// so a reply shows up without reloading the page.
import { Paperclip, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Avatar, Button, Spinner } from '@/components/ui';
import { ApiError, api, formatDate, upload, type UploadedFile } from '@/lib/client';
import type { Message } from '@/lib/chat';

const POLL_MS = 5000;
const MOST_FILES = 8;
/** The server sends this many at a time. */
const PAGE = 80;

function isPicture(file: { mime: string }): boolean {
  return file.mime.startsWith('image/');
}

function kindOf(file: File): 'image' | 'model' | 'document' {
  if (file.type.startsWith('image/')) return 'image';
  return /\.(stl|3mf|step|stp|obj)$/i.test(file.name) ? 'model' : 'document';
}

function bytes(size: number): string {
  return size > 1_048_576 ? `${(size / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

/** The time of a message: just the time today, the date as well before that. */
function stamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time : `${formatDate(iso)}, ${time}`;
}

interface Pending {
  file: File;
  progress: number;
  uploaded?: UploadedFile;
  error?: string;
}

export function OrderChat({
  orderId,
  initial,
  viewer,
  myName,
  theirName,
  canReply = true,
  className = '',
}: {
  orderId: string;
  initial: Message[];
  /** Whose side of the conversation is looking. Decides which bubbles are "mine". */
  viewer: 'buyer' | 'maker';
  myName: string;
  theirName: string;
  canReply?: boolean;
  className?: string;
}) {
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const lastId = useRef<string | undefined>(initial.at(-1)?.id);
  lastId.current = messages.at(-1)?.id ?? lastId.current;

  // Only follow new messages while the person is already at the bottom.
  const atBottom = () => {
    const element = list.current;
    return !element || element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  };
  const toBottom = () => {
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
  };

  useEffect(() => toBottom(), []);

  // The box for writing grows with the message, up to a few lines.
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = composer.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [text]);

  // Ask for what is newer than the last message on screen. Asking also tells the server this side has read them.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) {
        // With nothing on screen yet, everything the server has is new.
        const after = lastId.current;
        try {
          const result = await api<{ messages: Message[] }>(`/api/orders/${orderId}/messages${after ? `?after=${after}` : ''}`);
          if (!stopped && result.messages.length > 0) {
            const follow = atBottom();
            setMessages((current) => [...current, ...result.messages]);
            if (follow) requestAnimationFrame(toBottom);
            else setUnread((n) => n + result.messages.length);
          }
        } catch {
          /* asked again in a moment */
        }
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // The last message is read from a ref each time, so the timer is set up once.
  }, [orderId]);

  const mine = (message: Message) => (viewer === 'buyer') === message.fromBuyer;

  async function attach(files: FileList | null) {
    const chosen = [...(files ?? [])].filter((file) => file.size > 0).slice(0, MOST_FILES - pending.length);
    if (chosen.length === 0) return;
    setError('');
    // Each file is shown at once and fills in as it travels.
    setPending((current) => [...current, ...chosen.map((file) => ({ file, progress: 0 }))]);
    for (const file of chosen) {
      const update = (change: (item: Pending) => Pending) => setPending((current) => current.map((item) => (item.file === file ? change(item) : item)));
      try {
        const uploaded = await upload(file, kindOf(file), (fraction) => update((item) => ({ ...item, progress: fraction })));
        update((item) => ({ ...item, uploaded, progress: 1 }));
      } catch (caught) {
        update((item) => ({ ...item, error: caught instanceof ApiError ? caught.message : 'The file could not be uploaded.' }));
      }
    }
    if (input.current) input.current.value = '';
  }

  async function send() {
    const body = text.trim();
    const fileIds = pending.flatMap((item) => (item.uploaded ? [item.uploaded.id] : []));
    if ((!body && fileIds.length === 0) || sending) return;
    setSending(true);
    setError('');
    try {
      const result = await api<{ message: Message }>(`/api/orders/${orderId}/message`, { body: { body, fileIds } });
      setMessages((current) => [...current, result.message]);
      setText('');
      setPending([]);
      requestAnimationFrame(toBottom);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The message could not be sent.');
    } finally {
      setSending(false);
    }
  }

  /** What was said before what is on screen, for long conversations. */
  async function loadOlder() {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const result = await api<{ messages: Message[] }>(`/api/orders/${orderId}/messages?before=${first.id}`);
      if (result.messages.length === 0) setExhausted(true);
      const element = list.current;
      const before = element ? element.scrollHeight : 0;
      setMessages((current) => [...result.messages.filter((m) => !current.some((seen) => seen.id === m.id)), ...current]);
      // Stay on the message that was at the top, not on what was loaded above it.
      requestAnimationFrame(() => {
        if (element) element.scrollTop += element.scrollHeight - before;
      });
    } catch {
      /* nothing older, or it can be asked for again */
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <div className={`flex h-full min-h-[26rem] flex-col ${className}`}>
      <div
        ref={list}
        className="relative flex-1 overflow-y-auto px-4 py-4"
        onScroll={() => atBottom() && setUnread(0)}
        aria-label="Messages"
      >
        {messages.length >= PAGE && !exhausted && (
          <div className="pb-3 text-center">
            <button type="button" onClick={() => void loadOlder()} className="cursor-pointer text-xs font-bold text-brand underline" disabled={loadingOlder}>
              {loadingOlder ? 'Loading…' : 'Earlier messages'}
            </button>
          </div>
        )}
        {messages.length === 0 && <p className="py-8 text-center text-sm text-muted">No messages yet. Ask anything about this order.</p>}
        <ul className="space-y-2.5">
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const firstOfRun = !previous || previous.senderId !== message.senderId || Date.parse(message.createdAt) - Date.parse(previous.createdAt) > 5 * 60_000;
            // A line from the shop itself: a status change, not something someone typed.
            if (!message.senderId) {
              return (
                <li key={message.id} className="flex items-center gap-3 py-1.5">
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <span className="max-w-[85%] text-center text-xs font-semibold leading-relaxed text-muted">{message.body}</span>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                </li>
              );
            }
            const own = mine(message);
            return (
              <li key={message.id} className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}>
                {firstOfRun && (
                  <div className={`mb-1 flex items-center gap-2 text-xs font-bold text-muted ${own ? 'flex-row-reverse' : ''}`}>
                    <Avatar name={message.senderName || (own ? myName : theirName)} size={22} tone={own ? 'brand' : 'dark'} />
                    {message.senderName || (own ? myName : theirName)}
                  </div>
                )}
                <div className={`max-w-[86%] space-y-1.5 rounded-2xl px-3.5 py-2 text-[0.95rem] leading-relaxed ${own ? 'rounded-br-md bg-brand text-on-brand' : 'rounded-bl-md bg-surface-2 text-ink ring-1 ring-line'}`}>
                  {message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
                  {message.files.length > 0 && (
                    <ul className={`grid gap-1.5 ${message.files.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      {message.files.map((file) =>
                        isPicture(file) ? (
                          <li key={file.id} className={message.files.length === 1 ? 'max-w-56' : ''}>
                            <a href={`/api/files/${file.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-xl" aria-label={`Open ${file.name}`}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={`/api/files/${file.id}?w=480`} alt={file.name} loading="lazy" className="aspect-square w-full object-cover" />
                            </a>
                          </li>
                        ) : (
                          <li key={file.id}>
                            <a href={`/api/files/${file.id}?dl=1`} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold no-underline ${own ? 'bg-carbon/20 text-on-brand' : 'bg-surface text-ink ring-1 ring-line'}`}>
                              <span className="truncate">{file.name}</span>
                              <span className="shrink-0 opacity-70">{bytes(file.size)}</span>
                            </a>
                          </li>
                        ),
                      )}
                    </ul>
                  )}
                  <p className={`text-[11px] ${own ? 'text-on-brand/70' : 'text-muted'}`}>{stamp(message.createdAt)}</p>
                </div>
              </li>
            );
          })}
        </ul>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => {
              setUnread(0);
              toBottom();
            }}
            className="sticky bottom-2 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-carbon px-4 py-1.5 text-xs font-bold text-paper shadow-pop"
          >
            {unread} new {unread === 1 ? 'message' : 'messages'} ↓
          </button>
        )}
      </div>

      {canReply ? (
        <div className="border-t border-line bg-surface-2 p-3">
          {pending.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-2">
              {pending.map((item) => (
                <li key={`${item.file.name}-${item.file.lastModified}-${item.file.size}`} className={`flex max-w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs ${item.error ? 'bg-danger-soft text-danger' : 'bg-surface text-ink ring-1 ring-line'}`}>
                  {item.error ? (
                    <span className="max-w-56 truncate font-semibold">{item.error}</span>
                  ) : item.uploaded ? (
                    <>
                      <span className="max-w-56 truncate font-bold">{item.file.name}</span>
                      <span className="text-ok" aria-label="uploaded">
                        ✓
                      </span>
                    </>
                  ) : (
                    <>
                      <Spinner className="h-3 w-3" />
                      <span className="tabular max-w-56 truncate font-bold">{Math.round(item.progress * 100)}%</span>
                    </>
                  )}
                  <button type="button" onClick={() => setPending((current) => current.filter((p) => p !== item))} className="cursor-pointer text-muted hover:text-ink" aria-label={`Remove ${item.file.name}`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <input ref={input} type="file" multiple className="hidden" onChange={(event) => void attach(event.target.files)} accept="image/*,.pdf,.stl,.3mf,.step,.stp,.obj,.zip" />
            <button type="button" onClick={() => input.current?.click()} className="icon-btn shrink-0" aria-label="Attach photos or files" title="Attach photos or files">
              <Paperclip className="h-5 w-5" />
            </button>
            <textarea
              ref={composer}
              rows={1}
              maxLength={4000}
              value={text}
              placeholder="Write a message…"
              aria-label="Message"
              className="field max-h-40 min-h-11 flex-1 resize-none py-2.5"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                // Enter sends, as in any chat; Shift+Enter starts a new line.
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <Button type="submit" className="shrink-0 px-4" loading={sending} aria-label="Send">
              <Send className="h-5 w-5" />
            </Button>
          </form>
          {error && (
            <p className="mt-2 text-sm font-semibold text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      ) : (
        <p className="border-t border-line p-3 text-center text-xs text-muted">This conversation is closed.</p>
      )}
    </div>
  );
}
