import React, { useState } from 'react';
import { Link2, LogIn, Trash2, Tv } from 'lucide-react';
import type { Credentials } from '../types';
import { authenticate } from '../lib/iptvApi';
import { deleteSavedProfile, getSavedProfiles } from '../lib/storage';

interface LoginModalProps {
  onSuccess: (creds: Credentials) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ onSuccess }) => {
  const [tab, setTab] = useState<'xtream' | 'm3u'>('xtream');
  const [label, setLabel] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Credentials[]>(() => getSavedProfiles());

  const normalizeUrl = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    return trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `http://${trimmed}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let creds: Credentials;
    if (tab === 'm3u') {
      const url = normalizeUrl(m3uUrl);
      if (!url) {
        setError('Informe a URL completa da sua lista M3U.');
        return;
      }
      creds = {
        id: `m3u_${btoa(url).slice(0, 16)}`,
        label: label.trim() || 'Lista M3U',
        mode: 'm3u',
        serverUrl: url,
        username: '__M3U__',
        password: ''
      };
    } else {
      const srv = normalizeUrl(serverUrl);
      if (!srv || !username.trim() || !password.trim()) {
        setError('Preencha servidor, usuário e senha.');
        return;
      }
      creds = {
        id: `xt_${btoa(`${srv}|${username.trim()}`).slice(0, 16)}`,
        label: label.trim() || username.trim(),
        mode: 'xtream',
        serverUrl: srv,
        username: username.trim(),
        password: password.trim()
      };
    }

    setLoading(true);
    try {
      await authenticate(creds);
      onSuccess(creds);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao conectar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_rgba(14,165,233,0.18),_#060b16_60%)] p-4">
      <div className="glass-panel w-full max-w-md rounded-3xl p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-500/20 border border-sky-400/30 text-sky-400">
            <Tv className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Welington IPTV</h1>
            <p className="text-xs text-slate-400">Versão Web • Rápida e otimizada</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white/5 p-1 mb-5">
          <button
            type="button"
            onClick={() => {
              setTab('xtream');
              setError(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              tab === 'xtream' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Xtream Codes
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('m3u');
              setError(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              tab === 'm3u' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Lista M3U
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Nome da conta (opcional)
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex.: Minha Lista Principal"
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
            />
          </div>

          {tab === 'xtream' ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Servidor</label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://servidor.com:8080"
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Usuário</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="usuario"
                    className="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Senha</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">URL da Lista M3U</label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="http://servidor.com/get.php?..."
                  className="w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition"
          >
            <LogIn className="h-4 w-4" />
            {loading ? 'Validando conexão...' : 'Entrar'}
          </button>
        </form>

        {profiles.length > 0 && (
          <div className="mt-6 border-t border-white/10 pt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Contas salvas neste navegador
            </p>
            <div className="space-y-2 max-h-36 overflow-y-auto">
              {profiles.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 hover:bg-white/10 transition"
                >
                  <button
                    type="button"
                    onClick={() => onSuccess(p)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-semibold text-white">{p.label}</p>
                    <p className="truncate text-[11px] text-slate-400">
                      {p.mode === 'm3u' ? 'Lista M3U' : p.serverUrl}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfiles(deleteSavedProfile(p.id))}
                    className="ml-2 rounded-lg p-1.5 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
                    title="Remover"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
