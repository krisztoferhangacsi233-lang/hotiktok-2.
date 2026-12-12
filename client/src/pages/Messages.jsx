import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, timeAgo } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useSocketEvent, toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';

export default function Messages() {
  const { userId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [body, setBody] = useState('');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);

  async function loadConversations() {
    try {
      const data = await api.get('/messages/conversations');
      setConversations(data.conversations);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (!userId) {
      setThread(null);
      setMessages([]);
      return;
    }
    let active = true;
    api
      .get(`/messages/${userId}`)
      .then((data) => {
        if (!active) return;
        setThread(data.peer);
        setMessages(data.messages);
        loadConversations();
      })
      .catch((err) => active && toast(err.message, 'error'));
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  useSocketEvent('dm', (data) => {
    const incoming = data.message;
    if (!incoming) return;
    if (userId && incoming.from?.id === userId) {
      setMessages((current) => (current.some((m) => m.id === incoming.id) ? current : [...current, incoming]));
    }
    loadConversations();
  });

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const data = await api.get(`/search?q=${encodeURIComponent(term)}`);
        setResults(data.users.filter((entry) => entry.id !== user?.id));
      } catch {
        setResults([]);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [search, user?.id]);

  async function send(event) {
    event.preventDefault();
    const text = body.trim();
    if (!text || !userId) return;
    setSending(true);
    try {
      const data = await api.post('/messages', { toId: userId, body: text });
      setMessages((current) => [...current, data.message]);
      setBody('');
      loadConversations();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  const activePeer = useMemo(() => thread || conversations.find((c) => c.peer.id === userId)?.peer, [thread, conversations, userId]);

  return (
    <div className="page messages-page">
      <div className="messages-shell">
        <aside className={`messages-list card ${userId ? 'hide-mobile' : ''}`}>
          <div className="messages-list-head">
            <h1>Üzenetek</h1>
            <input
              className="input"
              placeholder="Keresés felhasználóra…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Felhasználó keresése üzenethez"
            />
          </div>

          {search.trim().length >= 2 && (
            <div className="messages-search-results">
              {results.length === 0 && <p className="muted small">Nincs találat.</p>}
              {results.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  className="conversation"
                  onClick={() => {
                    setSearch('');
                    navigate(`/uzenetek/${entry.id}`);
                  }}
                >
                  <Avatar user={entry} size={38} link={false} />
                  <span className="conversation-text">
                    <strong>{entry.displayName}</strong>
                    <span className="muted small">@{entry.username}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {loading && <div className="skeleton" style={{ height: 60 }} />}

          {!loading && conversations.length === 0 && (
            <p className="muted small messages-empty">
              Még nincs beszélgetésed. Keress valakit a fenti mezővel, és írj neki üzenetet!
            </p>
          )}

          {conversations.map((conversation) => (
            <Link
              key={conversation.peer.id}
              to={`/uzenetek/${conversation.peer.id}`}
              className={`conversation ${conversation.peer.id === userId ? 'active' : ''}`}
            >
              <Avatar user={conversation.peer} size={42} link={false} />
              <span className="conversation-text">
                <strong>{conversation.peer.displayName}</strong>
                <span className="muted small clamp-1">
                  {conversation.lastMessage.fromMe ? 'Te: ' : ''}
                  {conversation.lastMessage.body}
                </span>
              </span>
              <span className="conversation-meta">
                <span className="muted small">{timeAgo(conversation.lastMessage.createdAt)}</span>
                {conversation.unread > 0 && <span className="unread-badge">{conversation.unread}</span>}
              </span>
            </Link>
          ))}
        </aside>

        <section className={`messages-thread card ${userId ? '' : 'hide-mobile'}`}>
          {!userId && (
            <div className="thread-placeholder">
              <span className="empty-icon">💬</span>
              <h2>Válassz beszélgetést</h2>
              <p className="muted">A privát üzeneteid itt jelennek meg, valós időben.</p>
            </div>
          )}

          {userId && (
            <>
              <header className="thread-head">
                <Link to="/uzenetek" className="btn btn-ghost btn-sm mobile-only" aria-label="Vissza">
                  ←
                </Link>
                {activePeer ? (
                  <>
                    <Avatar user={activePeer} size={40} />
                    <div>
                      <strong>{activePeer.displayName}</strong>
                      <span className="muted small">@{activePeer.username}</span>
                    </div>
                  </>
                ) : (
                  <strong>Betöltés…</strong>
                )}
              </header>

              <div className="thread-messages">
                {messages.length === 0 && <p className="muted small thread-empty">Még nincs üzenet. Írj elsőként! ❄</p>}
                {messages.map((entry) => (
                  <div key={entry.id} className={`bubble ${entry.fromMe ? 'mine' : 'theirs'}`}>
                    <span>{entry.body}</span>
                    <time>{timeAgo(entry.createdAt)}</time>
                  </div>
                ))}
                <div ref={endRef} />
              </div>

              <form className="thread-form" onSubmit={send}>
                <input
                  className="input"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="Írj privát üzenetet…"
                  maxLength={1000}
                  aria-label="Privát üzenet"
                />
                <button type="submit" className="btn btn-primary" disabled={sending || !body.trim()}>
                  Küldés
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
