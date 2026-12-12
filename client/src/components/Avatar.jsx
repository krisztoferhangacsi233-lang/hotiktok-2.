import React from 'react';
import { Link } from 'react-router-dom';

export default function Avatar({ user, size = 44, link = true, ring = false }) {
  const name = user?.displayName || user?.username || '?';
  const initial = name.trim().charAt(0).toUpperCase() || '❄';
  const style = { width: size, height: size, fontSize: Math.max(12, size * 0.42) };

  const content = (
    <span className={`avatar ${ring ? 'avatar-ring' : ''}`} style={style}>
      {user?.avatarUrl ? (
        <img src={user.avatarUrl} alt={`${name} profilképe`} loading="lazy" />
      ) : (
        <span className="avatar-initial" aria-hidden="true">
          {initial}
        </span>
      )}
    </span>
  );

  if (link && user?.username) {
    return (
      <Link to={`/u/${user.username}`} className="avatar-link" aria-label={`${name} profilja`}>
        {content}
      </Link>
    );
  }
  return content;
}
