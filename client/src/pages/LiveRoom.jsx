import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, compact } from '../api.js';
import { useAuth } from '../auth.jsx';
import { sendSocket } from '../socket.js';
import { useSocketEvent, toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';

const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

export default function LiveRoom() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [stream, setStream] = useState(null);
  const [role, setRole] = useState(null);
  const [viewers, setViewers] = useState(0);
  const [likes, setLikes] = useState(0);
  const [chat, setChat] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [needsTap, setNeedsTap] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [wsReady, setWsReady] = useState(false);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peersRef = useRef(new Map());
  const pendingIceRef = useRef(new Map());
  const chatEndRef = useRef(null);

  const streamId = id;

  const cleanup = useCallback(() => {
    for (const pc of peersRef.current.values()) {
      try {
        pc.close();
      } catch {
        /* ignore */
      }
    }
    peersRef.current.clear();
    pendingIceRef.current.clear();
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) track.stop();
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get(`/live/${streamId}`)
      .then((data) => {
        if (!active) return;
        setStream(data.stream);
        setLikes(data.stream.likes);
        setViewers(data.stream.viewers);
        setChat(data.chat);
        setEnded(data.stream.status !== 'live');
      })
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [streamId]);

  // Csatlakozás a szobához – újrapróbál, amíg a WebSocket fel nem épül.
  useEffect(() => {
    let active = true;
    const tryJoin = () => {
      if (!active) return;
      if (sendSocket({ type: 'stream:join', streamId })) {
        setWsReady(true);
        return;
      }
      setTimeout(tryJoin, 600);
    };
    tryJoin();
    return () => {
      active = false;
      sendSocket({ type: 'stream:leave' });
      cleanup();
    };
  }, [streamId, cleanup]);

  const createPeerForViewer = useCallback(
    async (viewerId) => {
      if (!localStreamRef.current) return;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peersRef.current.set(viewerId, pc);
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSocket({
            type: 'signal',
            streamId,
            to: viewerId,
            payload: { kind: 'ice', candidate: event.candidate },
          });
        }
      };
      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
          peersRef.current.delete(viewerId);
        }
      };
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSocket({
          type: 'signal',
          streamId,
          to: viewerId,
          payload: { kind: 'offer', sdp: pc.localDescription },
        });
      } catch {
        setMediaError('Nem sikerült elindítani a kapcsolatot az egyik nézővel.');
      }
    },
    [streamId]
  );

  const startBroadcast = useCallback(async () => {
    if (localStreamRef.current) return;
    setStartingCamera(true);
    setMediaError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('A böngésződ nem támogatja a kamera használatát. Használj friss Chrome-ot vagy Safarit.');
        return;
      }
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      localStreamRef.current = media;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = media;
        localVideoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const messageText =
        err?.name === 'NotAllowedError'
          ? 'A kamera/mikrofon engedélyt megtagadtad. Engedélyezd a böngésző beállításaiban, majd próbáld újra.'
          : err?.name === 'NotFoundError'
            ? 'Nem található kamera vagy mikrofon az eszközön.'
            : 'A kamera elindítása nem sikerült.';
      setMediaError(messageText);
    } finally {
      setStartingCamera(false);
    }
  }, []);

  async function handleSignal(data) {
    const { payload, from, role: senderRole } = data;
    if (!payload) return;

    if (senderRole === 'host' && payload.kind === 'offer') {
      // Nézői oldal: kizárólag fogadás, saját kamerát soha nem nyitunk.
      const existing = peersRef.current.get('host');
      if (existing) existing.close();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peersRef.current.set('host', pc);
      pc.ontrack = (event) => {
        if (remoteVideoRef.current && event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
          remoteVideoRef.current.play().catch(() => setNeedsTap(true));
        }
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSocket({
            type: 'signal',
            streamId,
            to: from,
            payload: { kind: 'ice', candidate: event.candidate },
          });
        }
      };
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        const queued = pendingIceRef.current.get('host') || [];
        for (const candidate of queued) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
        pendingIceRef.current.delete('host');
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSocket({
          type: 'signal',
          streamId,
          to: from,
          payload: { kind: 'answer', sdp: pc.localDescription },
        });
      } catch {
        setError('A videó kapcsolat felépítése nem sikerült.');
      }
      return;
    }

    if (payload.kind === 'answer') {
      const pc = peersRef.current.get(from);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp)).catch(() => {});
      }
      return;
    }

    if (payload.kind === 'ice') {
      const pc = peersRef.current.get(from);
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
      } else {
        const queue = pendingIceRef.current.get(from) || [];
        queue.push(payload.candidate);
        pendingIceRef.current.set(from, queue);
      }
    }
  }

  useSocketEvent(null, (data) => {
    switch (data.type) {
      case 'stream:joined':
        if (data.streamId !== streamId) return;
        setRole(data.role);
        setViewers(data.viewers);
        setChat(data.chat || []);
        setWsReady(true);
        break;
      case 'stream:viewers':
        if (data.streamId === streamId) setViewers(data.viewers);
        break;
      case 'stream:viewer-joined':
        if (data.streamId === streamId && data.viewerId) createPeerForViewer(data.viewerId);
        break;
      case 'chat':
        if (data.streamId === streamId && data.message) {
          setChat((current) => (current.some((m) => m.id === data.message.id) ? current : [...current, data.message]));
        }
        break;
      case 'stream:like':
        if (data.streamId === streamId) setLikes(data.likes);
        break;
      case 'stream:ended':
        if (data.streamId === streamId) {
          setEnded(true);
          cleanup();
        }
        break;
      case 'signal':
        if (data.streamId === streamId) handleSignal(data);
        break;
      case 'error':
        if (data.code === 'stream_ended') setEnded(true);
        if (data.message) toast(data.message, 'error');
        break;
      default:
        break;
    }
  });

  // A közvetítő akkor indítja a kamerát, amikor a szoba már él.
  useEffect(() => {
    if (role === 'host' && !ended) startBroadcast();
  }, [role, ended, startBroadcast]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length]);

  function sendChat(event) {
    event.preventDefault();
    const body = message.trim();
    if (!body) return;
    if (!sendSocket({ type: 'stream:chat', streamId, body })) {
      toast('A kapcsolat még épül. Próbáld újra egy pillanat múlva.', 'error');
      return;
    }
    setMessage('');
  }

  async function like() {
    if (!user) return;
    try {
      const data = await api.post(`/live/${streamId}/like`);
      setLikes(data.likes);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function endStream() {
    if (!window.confirm('Biztosan befejezed az élő adást?')) return;
    try {
      await api.post(`/live/${streamId}/end`);
      setEnded(true);
      cleanup();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  if (error && !stream) {
    return (
      <div className="page">
        <div className="empty card">
          <span className="empty-icon">❄</span>
          <h2>Az adás nem található</h2>
          <p className="muted">{error}</p>
          <Link to="/live" className="btn btn-primary">
            Vissza az adásokhoz
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page live-room">
      <div className="live-room-head">
        <div>
          <p className="eyebrow">
            <span className="live-dot" aria-hidden="true" /> {ended ? 'AZ ADÁS VÉGET ÉRT' : 'ÉLŐ'}
          </p>
          <h1>{stream?.title || 'Élő adás'}</h1>
          <p className="muted">
            {stream?.host?.displayName} · @{stream?.host?.username} · 👁 {compact(viewers)} néző · ❤ {compact(likes)}
          </p>
        </div>
        <div className="live-room-actions">
          <button type="button" className="btn btn-ghost" onClick={like} disabled={!user || ended}>
            ❤ Kedvelés
          </button>
          {role === 'host' && !ended && (
            <button type="button" className="btn btn-danger" onClick={endStream}>
              Adás befejezése
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/live')}>
            Kilépés
          </button>
        </div>
      </div>

      {role === 'host' ? (
        <section className="live-stage card">
          <video ref={localVideoRef} className="live-video" muted autoPlay playsInline />
          <div className="live-stage-overlay">
            <span className="live-badge">
              <span className="live-dot" aria-hidden="true" /> SAJÁT ADÁSOD
            </span>
            <span className="live-stage-note">
              {startingCamera ? 'Kamera indítása…' : localStreamRef.current ? 'Kamera és mikrofon él' : 'Kamera indítása…'}
            </span>
          </div>
          {mediaError && (
            <div className="live-media-error">
              <p>{mediaError}</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={startBroadcast}>
                Kamera újrapróbálása
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="live-stage card">
          <video
            ref={remoteVideoRef}
            className="live-video"
            autoPlay
            playsInline
            controls={needsTap}
            onClick={() => {
              remoteVideoRef.current?.play().catch(() => {});
              setNeedsTap(false);
            }}
          />
          {!ended && (
            <div className="live-stage-overlay">
              <span className="live-badge">
                <span className="live-dot" aria-hidden="true" /> ÉLŐ
              </span>
              <span className="live-stage-note">
                {wsReady ? 'Csatlakozva a szobához' : 'Kapcsolódás…'}
              </span>
            </div>
          )}
          {needsTap && (
            <button type="button" className="play-overlay" onClick={() => remoteVideoRef.current?.play().catch(() => {})}>
              ▶ Hang bekapcsolása
            </button>
          )}
          {ended && (
            <div className="live-ended">
              <span className="empty-icon">❄</span>
              <h2>Az adás véget ért</h2>
              <p className="muted">Köszönjük, hogy velünk nézted!</p>
              <Link to="/live" className="btn btn-primary">
                További adások
              </Link>
            </div>
          )}
          <p className="viewer-note">
            Nézőként csak megtekintheted az adást – a kamerád és a mikrofonod nem kapcsol be.
          </p>
        </section>
      )}

      <section className="live-chat card">
        <header className="live-chat-head">
          <h2>Élő chat</h2>
          <span className="muted">{chat.length} üzenet</span>
        </header>
        <div className="chat-list">
          {chat.length === 0 && <p className="muted chat-empty">Legyél te az első, aki köszön az adásban! ❄</p>}
          {chat.map((entry) => (
            <div key={entry.id} className="chat-msg">
              <Avatar user={entry.user} size={30} link={false} />
              <div>
                <strong>{entry.user.displayName}</strong>
                <span className="chat-body">{entry.body}</span>
              </div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>
        <form className="chat-form" onSubmit={sendChat}>
          <input
            className="input"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={user ? 'Írj az adásba…' : 'Jelentkezz be a chateléshez'}
            maxLength={400}
            disabled={!user || ended}
            aria-label="Élő chat üzenet"
          />
          <button type="submit" className="btn btn-primary" disabled={!user || ended || !message.trim()}>
            Küldés
          </button>
        </form>
      </section>
    </div>
  );
}
