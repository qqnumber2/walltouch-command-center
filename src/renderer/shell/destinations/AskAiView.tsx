import { MessageSquare, Plus, Send, Settings2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type JSX } from "react";
import { ASK_AI_PROMPT_LIMIT, type AskAiShellApi, type AskAiSnapshot } from "../../../shared/askAi";
import { Pressable } from "../../shared/interaction/Pressable";
import "./ask-ai.css";

export function AskAiView({ api }: { readonly api: AskAiShellApi }): JSX.Element {
  const [snapshot, setSnapshot] = useState<AskAiSnapshot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [key, setKey] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const messagesEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void api.getAskAi().then((next) => {
      if (!active) return;
      setSnapshot(next);
      setSelected(next.pendingConversationId ?? next.conversations[0]?.id ?? null);
    }).catch(() => { if (active) setError("Ask AI could not load your chats. Try opening Ask AI again."); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!snapshot?.pendingConversationId) return;
    let active = true;
    const timer = window.setInterval(() => {
      void api.getAskAi().then((next) => { if (active) setSnapshot(next); }).catch(() => { if (active) setError("Chat status could not refresh. Reopen Ask AI to check the answer."); });
    }, 1_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, snapshot?.pendingConversationId]);

  const conversation = snapshot?.conversations.find((chat) => chat.id === selected);
  const busy = pending || Boolean(snapshot?.pendingConversationId);
  const showSettings = settingsOpen || snapshot?.configured === false;
  const lastMessage = conversation?.messages.at(-1);
  useEffect(() => { messagesEnd.current?.scrollIntoView?.({ block: "nearest" }); }, [selected, lastMessage?.id, submitted]);

  async function send(text: string, retryMessageId?: string): Promise<void> {
    if (busyRef.current || busy || !snapshot?.configured || !text.trim()) return;
    busyRef.current = true;
    setPending(true);
    setError(null);
    const previousMessageIds = new Set(snapshot.conversations.flatMap((chat) => chat.messages.map((message) => message.id)));
    if (!retryMessageId) setSubmitted(text.trim());
    try {
      const next = await api.sendAskAi({ conversationId: selected, text: text.trim(), ...(retryMessageId ? { retryMessageId } : {}) });
      setSnapshot(next);
      const chat = next.conversations.find((entry) => (selected === null || entry.id === selected)
        && entry.messages.some((message) => message.role === "user" && message.text === text.trim() && !previousMessageIds.has(message.id)));
      if (!retryMessageId && chat) {
        setSelected(chat.id);
        setDraft("");
      }
    } catch { setError("Your message could not be sent. Your draft is still here; try again when ready."); }
    finally { busyRef.current = false; setPending(false); setSubmitted(null); }
  }

  async function configure(nextKey: string | null): Promise<void> {
    if (busyRef.current || busy) return;
    busyRef.current = true;
    setPending(true);
    setError(null);
    try {
      const next = await api.configureAskAiKey(nextKey);
      setSnapshot(next);
      setKey("");
      setSettingsOpen(false);
    } catch { setError("The API key could not be saved securely. Check device encryption and try again."); }
    finally { busyRef.current = false; setPending(false); }
  }

  function submit(event: FormEvent): void { event.preventDefault(); void send(draft); }

  return <section className="ask-ai-view" aria-labelledby="ask-ai-heading" data-stage-destination="chatgpt">
    <header className="ask-ai-heading">
      <div><span className="kicker">A LITTLE HELP, RIGHT HERE</span><h1 id="ask-ai-heading"><Sparkles aria-hidden="true" /> Ask AI</h1></div>
      <Pressable aria-label="AI connection settings" aria-expanded={showSettings} onClick={() => setSettingsOpen((value) => !value)}><Settings2 aria-hidden="true" /></Pressable>
    </header>
    <div className="ask-ai-workspace">
      <aside className="ask-ai-sidebar" aria-label="Saved chats">
        <Pressable className="ask-ai-new" disabled={busy} onClick={() => { setSelected(null); setDraft(""); setError(null); }}><Plus aria-hidden="true" /> New chat</Pressable>
        <div className="ask-ai-chat-list">{snapshot?.conversations.map((chat) => <Pressable key={chat.id} className="ask-ai-chat-link" aria-pressed={selected === chat.id} disabled={busy} onClick={() => { setSelected(chat.id); setDraft(""); setError(null); }}>
          <MessageSquare aria-hidden="true" /><span>{chat.title}</span>
        </Pressable>)}</div>
        <p className="ask-ai-history-note">Chats are saved on this device, including after a restart.</p>
      </aside>
      <div className="ask-ai-conversation">
        {showSettings && <div className="ask-ai-settings">
          <h2>{snapshot?.configured ? "OpenAI connection" : "Connect OpenAI"}</h2>
          <p>OpenAI API billing is separate from ChatGPT. A ChatGPT subscription does not include API usage. Each message uses your API account and may incur a charge.</p>
          <p>Your key is encrypted on this device. Only messages in the current chat are sent to OpenAI; your calendar, tasks, and other app data are not attached.</p>
          <form onSubmit={(event) => { event.preventDefault(); void configure(key); }}>
            <label htmlFor="ask-ai-key">OpenAI API key</label>
            <input id="ask-ai-key" type="password" autoComplete="off" spellCheck={false} value={key} maxLength={4096} onChange={(event) => setKey(event.target.value)} placeholder={snapshot?.configured ? "Replace saved API key" : "Paste your API key"} />
            <div className="ask-ai-key-actions">
              <Pressable type="submit" className="primary-button" disabled={busy || key.trim().length < 8}>Save API key</Pressable>
              <Pressable type="button" onClick={() => { void api.openAskAiSetup().catch(() => setError("OpenAI setup could not open. Visit platform.openai.com/api-keys in your browser.")); }}>Open API key setup</Pressable>
              {snapshot?.configured && <Pressable type="button" disabled={busy} onClick={() => void configure(null)}>Remove saved key</Pressable>}
            </div>
          </form>
        </div>}
        {!snapshot && !error && <p role="status">Loading your chats…</p>}
        <div className="ask-ai-messages" role="log" aria-label="Conversation" aria-live="polite" aria-busy={busy}>
          {snapshot && !conversation?.messages.length && !submitted && <div className="ask-ai-empty"><Sparkles aria-hidden="true" /><h2>Ask anything. Make a little space.</h2><p>Work through an idea, find the right words, or ask for an explanation.</p><div className="ask-ai-suggestions">{["Help me plan a relaxed evening", "Explain something simply", "Help me write a thoughtful message"].map((text) => <Pressable key={text} disabled={busy} onClick={() => setDraft(text)}>{text}</Pressable>)}</div></div>}
          {conversation?.messages.map((message) => <article className={`ask-ai-message ask-ai-message-${message.role}`} key={message.id}><span className="ask-ai-message-label">{message.role === "user" ? "You" : "Ask AI"}</span><p>{message.text}</p>{message.status === "failed" && <small>This message did not finish. Retry when ready.</small>}</article>)}
          {submitted && <article className="ask-ai-message ask-ai-message-user"><span className="ask-ai-message-label">You</span><p>{submitted}</p></article>}
          {busy && <p className="ask-ai-pending" role="status">{submitted || snapshot?.pendingConversationId ? "Thinking… You can leave this page and return to your answer." : "Saving connection…"}</p>}
          <div ref={messagesEnd} />
        </div>
        {(error || snapshot?.error) && <p className="ask-ai-error" role="alert">{error ?? snapshot?.error?.message}</p>}
        {lastMessage?.status === "failed" && <Pressable className="ask-ai-retry" disabled={busy || !snapshot?.configured} onClick={() => void send(lastMessage.text, lastMessage.id)}>Retry last message</Pressable>}
        <form className="ask-ai-composer" onSubmit={submit}>
          <label htmlFor="ask-ai-prompt">Your message</label>
          <textarea id="ask-ai-prompt" rows={3} value={draft} disabled={!snapshot || busy} maxLength={ASK_AI_PROMPT_LIMIT} placeholder="What’s on your mind?" onChange={(event) => setDraft(event.target.value)} />
          <div className="ask-ai-composer-bottom"><span>{draft.length.toLocaleString()} / {ASK_AI_PROMPT_LIMIT.toLocaleString()}</span><Pressable type="submit" className="primary-button" disabled={!snapshot?.configured || busy || !draft.trim()}><Send aria-hidden="true" /> Send message</Pressable></div>
        </form>
        <p className="ask-ai-footnote">{snapshot?.model ?? "OpenAI"} · AI can make mistakes. Check important details. This chat cannot change your app or device.</p>
      </div>
    </div>
  </section>;
}
