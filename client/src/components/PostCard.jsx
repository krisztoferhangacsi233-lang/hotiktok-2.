import React, { useEffect, useRef, useState } from 'react';
import { api, compact, timeAgo } from '../api.js';
import { toast } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import Avatar from './Avatar.jsx';

export default function PostCard({ post, onChange, onDeleted }) {
  const { user, isStaff } = useAuth();
  const [liked, setLiked] = useState(post.likedByMe);
  const [likeCount, setLikeCount] = useState(post.likeCount);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const viewed = useRef(false);
  const videoRef = useRef(null);

  useEffect(() => {
    setLiked(post.likedByMe);
    setLikeCount(post.likeCount);
  }, [post.id, post.likedByMe, post.likeCount]);

  async function toggleLike() {
    if (!user) {
      toast('Jelentkezz be a kedveléshez.', 'error');
      return;
    }
    if (busy) return;
    setBusy(true);
    const optimistic = !liked;
    setLiked(optimistic);
    setLikeCount((count) => Math.max(0, count + (optimistic ? 1 : -1)));
    try {
      const data = await api.post(`/posts/${post.id}/like`);
      setLiked(data.liked);
      setLikeCount(data.likeCount);
      onChange?.(post.id, data.liked, data.likeCount);
    } catch (error) {
      setLiked(!optimistic);
      setLikeCount((count) => Math.max(0, count + (optimistic ? -1 : 1)));
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function countView() {
    if (viewed.current) return;
    viewed.current = true;
    api.post(`/posts/${post.id}/view`).catch(() => {});
  }

  async function remove() {
    if (!window.confirm('Biztosan törlöd ezt a bejegyzést?')) return;
    try {
      await api.del(`/posts/${post.id}`);
      toast('A bejegyzés törölve.', 'success');
      onDeleted?.(post.id);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  const canDelete = user && (post.author.id === user.id || isStaff);

  return (
    <article className="post-card card">
      <header className="post-head">
        <Avatar user={post.author} size={44} />
        <div className="post-head-text">
          <div className="post-author-line">
            <span className="post-author">{post.author.displayName}</span>
            <span className="post-username">@{post.author.username}</span>
          </div>
          <time className="post-time" dateTime={post.createdAt}>
            {timeAgo(post.createdAt)}
          </time>
        </div>
        {canDelete && (
          <button type="button" className="btn-icon btn-ghost" onClick={remove} aria-label="Bejegyzés törlése">
            🗑
          </button>
        )}
      </header>

      <div className={`post-media ${post.kind === 'video' ? 'is-video' : ''}`}>
        {post.kind === 'video' ? (
          <video
            ref={videoRef}
            src={post.mediaUrl}
            playsInline
            loop
            controls={playing}
            preload="metadata"
            onPlay={() => {
              setPlaying(true);
              countView();
            }}
            onPause={() => setPlaying(false)}
            onClick={() => {
              const video = videoRef.current;
              if (!video) return;
              if (video.paused) video.play().catch(() => {});
              else video.pause();
            }}
          />
        ) : (
          <img src={post.mediaUrl} alt={post.caption || 'HÓTIKTOK bejegyzés'} loading="lazy" />
        )}
        {post.kind === 'video' && !playing && (
          <button type="button" className="play-overlay" aria-label="Lejátszás">
            ▶
          </button>
        )}
        <span className="media-chip">{post.kind === 'video' ? 'VIDEÓ' : 'KÉP'}</span>
      </div>

      {post.caption && <p className="post-caption">{post.caption}</p>}

      <footer className="post-actions">
        <button
          type="button"
          className={`like-btn ${liked ? 'liked' : ''}`}
          onClick={toggleLike}
          aria-pressed={liked}
          aria-label={liked ? 'Kedvelés visszavonása' : 'Kedvelés'}
        >
          <span className="heart" aria-hidden="true">
            {liked ? '❤' : '♡'}
          </span>
          <span>{compact(likeCount)}</span>
        </button>
        <span className="post-views" title="Megtekintések">
          👁 {compact(post.views)}
        </span>
      </footer>
    </article>
  );
}
