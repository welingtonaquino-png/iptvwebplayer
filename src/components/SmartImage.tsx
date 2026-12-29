import React, { useEffect, useState } from 'react';
import { Clapperboard, Film, Tv } from 'lucide-react';
import type { StreamType } from '../types';

interface SmartImageProps {
  src?: string;
  alt: string;
  type: StreamType;
  className?: string;
  fit?: 'cover' | 'contain';
}

export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  alt,
  type,
  className = '',
  fit = 'cover'
}) => {
  const [stage, setStage] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setStage(0);
  }, [src]);

  const trimmed = (src || '').trim();
  const isHttp = trimmed.toLowerCase().startsWith('http://');

  // Stage 0: try original URL (or https upgraded first if page is https to avoid mixed content)
  // Stage 1: fallback to original if upgraded failed
  // Stage 2: clean visual fallback icon
  const currentSrc =
    !trimmed || stage === 2
      ? ''
      : stage === 0 && isHttp
        ? 'https://' + trimmed.slice(7)
        : trimmed;

  const handleError = () => {
    if (stage === 0 && isHttp) {
      setStage(1);
    } else {
      setStage(2);
    }
  };

  if (!currentSrc) {
    const initials = alt
      .replace(/[^a-zA-Z0-9À-ÿ ]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');

    const Icon = type === 'live' ? Tv : type === 'series' ? Clapperboard : Film;
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-800/80 via-slate-900 to-slate-950 text-slate-400 select-none ${className}`}
      >
        <Icon className="h-6 w-6 opacity-60" />
        {initials && <span className="mt-1 text-[10px] font-bold tracking-wider opacity-60">{initials}</span>}
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={handleError}
      className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
};
