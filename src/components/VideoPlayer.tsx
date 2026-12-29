import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Shield,
  Volume2,
  VolumeX
} from 'lucide-react';
import { proxiedUrl } from '../lib/iptvApi';

interface VideoPlayerProps {
  title: string;
  subtitle?: string;
  sourceUrl: string;
  isLive: boolean;
  useProxy: boolean;
  preferHls: boolean;
  onToggleProxy: () => void;
  onToggleHls?: () => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  title,
  subtitle,
  sourceUrl,
  isLive,
  useProxy,
  preferHls,
  onToggleProxy,
  onToggleHls
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const effectiveUrl = useProxy
    ? proxiedUrl(sourceUrl, sourceUrl.toLowerCase().includes('.m3u8'))
    : sourceUrl;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !effectiveUrl) return;

    let hls: Hls | null = null;
    let tsPlayer: mpegts.Player | null = null;

    setLoading(true);
    setErrorMsg(null);

    const lower = sourceUrl.toLowerCase();
    const isHls = lower.includes('.m3u8');
    const isTs = lower.endsWith('.ts') && !isHls;

    const tryPlay = () => {
      video
        .play()
        .then(() => {
          setPlaying(true);
          setLoading(false);
        })
        .catch(() => {
          setLoading(false);
        });
    };

    if (isHls) {
      if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: isLive,
          backBufferLength: 30
        });
        hls.loadSource(effectiveUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, tryPlay);
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            setLoading(false);
            setErrorMsg(
              useProxy
                ? 'Falha ao reproduzir stream HLS mesmo via Proxy.'
                : 'Stream bloqueado pelo navegador (CORS/HTTP). Clique em "Usar Proxy" abaixo.'
            );
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = effectiveUrl;
        tryPlay();
      } else {
        setErrorMsg('Este navegador não suporta HLS (.m3u8).');
        setLoading(false);
      }
    } else if (isTs && mpegts.getFeatureList().mseLivePlayback) {
      tsPlayer = mpegts.createPlayer(
        {
          type: 'mpegts',
          isLive,
          url: effectiveUrl
        },
        {
          enableWorker: true,
          liveBufferLatencyChasing: true
        }
      );
      tsPlayer.attachMediaElement(video);
      tsPlayer.load();
      tryPlay();
      tsPlayer.on(mpegts.Events.ERROR, () => {
        setLoading(false);
        setErrorMsg(
          useProxy
            ? 'Erro ao tocar MPEG-TS. Tente alternar para HLS (.m3u8).'
            : 'Bloqueio de rede/CORS no MPEG-TS. Tente ativar "Usar Proxy" ou mudar para HLS.'
        );
      });
    } else {
      video.src = effectiveUrl;
      video.load();
      tryPlay();
    }

    const onPlaying = () => {
      setPlaying(true);
      setLoading(false);
      setErrorMsg(null);
    };
    const onPause = () => setPlaying(false);
    const onWaiting = () => setLoading(true);
    const onError = () => {
      setLoading(false);
      setErrorMsg(
        useProxy
          ? 'Não foi possível reproduzir este vídeo (formato ou servidor indisponível).'
          : 'Erro de reprodução direta (HTTP/CORS). Clique em "Usar Proxy" para tentar novamente.'
      );
    };

    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('error', onError);

    return () => {
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('error', onError);
      if (hls) hls.destroy();
      if (tsPlayer) {
        try {
          tsPlayer.pause();
          tsPlayer.unload();
          tsPlayer.detachMediaElement();
          tsPlayer.destroy();
        } catch {
          // ignore cleanup error
        }
      }
      video.removeAttribute('src');
      video.load();
    };
  }, [effectiveUrl, sourceUrl, isLive, useProxy, reloadNonce]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const changeVolume = (val: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = val;
    v.muted = val === 0;
    setVolume(val);
    setMuted(v.muted);
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const togglePip = () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    } else {
      v.requestPictureInPicture?.().catch(() => {});
    }
  };

  return (
    <div
      ref={containerRef}
      className="group relative aspect-video w-full overflow-hidden rounded-2xl bg-black border border-white/10 shadow-2xl"
    >
      <video
        ref={videoRef}
        className="h-full w-full object-contain bg-black"
        playsInline
        controls={!isLive}
        onClick={isLive ? togglePlay : undefined}
      />

      {/* Top info bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent p-4 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {isLive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                AO VIVO
              </span>
            )}
            <h2 className="truncate text-sm sm:text-base font-semibold text-white">{title}</h2>
          </div>
          {subtitle && <p className="mt-0.5 truncate text-xs text-slate-300">{subtitle}</p>}
        </div>
      </div>

      {/* Loading spinner */}
      {loading && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
        </div>
      )}

      {/* Error overlay */}
      {errorMsg && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-6 text-center backdrop-blur-sm">
          <p className="max-w-md text-sm text-slate-200">{errorMsg}</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={onToggleProxy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition"
            >
              <Shield className="h-4 w-4" />
              {useProxy ? 'Desativar Proxy' : 'Usar Proxy'}
            </button>
            {isLive && onToggleHls && (
              <button
                onClick={onToggleHls}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
              >
                Alternar para {preferHls ? 'MPEG-TS (.ts)' : 'HLS (.m3u8)'}
              </button>
            )}
            <button
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
            >
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </button>
          </div>
        </div>
      )}

      {/* Bottom custom controls (Live or quick toggles) */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 py-3 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
        <div className="flex items-center gap-2">
          <button
            onClick={togglePlay}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 transition"
            title={playing ? 'Pausar' : 'Reproduzir'}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>

          <button
            onClick={toggleMute}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 transition"
            title={muted ? 'Ativar som' : 'Silenciar'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => changeVolume(parseFloat(e.target.value))}
            className="hidden w-20 accent-sky-400 sm:block"
          />
        </div>

        <div className="flex items-center gap-2">
          {isLive && onToggleHls && (
            <button
              onClick={onToggleHls}
              className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 transition"
              title="Alternar formato de stream"
            >
              {preferHls ? 'HLS' : 'TS'}
            </button>
          )}

          <button
            onClick={onToggleProxy}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
              useProxy
                ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40'
                : 'bg-white/10 text-slate-200 hover:bg-white/20'
            }`}
            title="Alternar Proxy de vídeo (útil para servidores HTTP)"
          >
            {useProxy ? 'Proxy ON' : 'Direto'}
          </button>

          <button
            onClick={togglePip}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 transition"
            title="Picture-in-Picture"
          >
            <PictureInPicture2 className="h-4 w-4" />
          </button>

          <button
            onClick={toggleFullscreen}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 transition"
            title="Tela cheia"
          >
            {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
