import React from 'react';
import { Link } from 'react-router-dom';

export function Snowflake({ className = '', spin = false }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`snowflake-svg ${spin ? 'spin' : ''} ${className}`}
      role="img"
      aria-label="hópehely"
    >
      <defs>
        <linearGradient id="flakeIce" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#c9ecff" />
          <stop offset="100%" stopColor="#6cb9f0" />
        </linearGradient>
        <filter id="flakeGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g
        stroke="url(#flakeIce)"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
        filter="url(#flakeGlow)"
      >
        <g transform="translate(32 32)">
          {[0, 60, 120].map((angle) => (
            <g key={angle} transform={`rotate(${angle})`}>
              <line x1="0" y1="-26" x2="0" y2="26" />
              <line x1="0" y1="-26" x2="-7" y2="-18" />
              <line x1="0" y1="-26" x2="7" y2="-18" />
              <line x1="0" y1="-17" x2="-6" y2="-11" />
              <line x1="0" y1="-17" x2="6" y2="-11" />
              <line x1="0" y1="26" x2="-7" y2="18" />
              <line x1="0" y1="26" x2="7" y2="18" />
            </g>
          ))}
        </g>
        <circle cx="32" cy="32" r="3.2" fill="#eaf7ff" stroke="none" />
      </g>
    </svg>
  );
}

export default function Logo({ to = '/', compact = false }) {
  return (
    <Link to={to} className={`brand ${compact ? 'brand-compact' : ''}`} aria-label="HÓTIKTOK főoldal">
      <span className="brand-flake">
        <Snowflake spin />
      </span>
      <span className="brand-text">
        HÓ<span className="brand-accent">TIKTOK</span>
      </span>
      {!compact && <span className="brand-spark" aria-hidden="true">❄</span>}
    </Link>
  );
}
