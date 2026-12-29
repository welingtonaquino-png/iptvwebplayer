import React, { useEffect, useMemo, useState } from 'react';
import {
  Clapperboard,
  Film,
  Heart,
  LogOut,
  Palette,
  Play,
  RefreshCw,
  Search,
  Tv,
  X
} from 'lucide-react';
import type { CategoryItem, Credentials, EpgItem, EpisodeItem, SeriesDetails, StreamItem, StreamType, ThemeId } from './types';
import {
  getActiveCreds,
  getFavorites,
  getTheme,
  getUseVideoProxy,
  loadCatalogCache,
  normalizeSearch,
  saveCatalogCache,
  saveFavorites,
  setActiveCreds,
  setTheme,
  setUseVideoProxy
} from './lib/storage';
import { buildPlayableUrl, getSeriesDetails, getShortEpg, syncCatalog } from './lib/iptvApi';
import { LoginModal } from './components/LoginModal';
import { VideoPlayer } from './components/VideoPlayer';

type ActiveTab = StreamType | 'favorites';

const PAGE_STEP = 120;

const THEME_BG: Record<ThemeId, string> = {
  sky: 'bg-[#060b16]',
  amoled: 'bg-black',
  cinema: 'bg-[#12090c]'
};

const THEME_ACCENT: Record<ThemeId, string> = {
  sky: 'bg-sky-500 text-slate-950',
  amoled: 'bg-white text-black',
  cinema: 'bg-red-600 text-white'
};

export function App() {
  const [creds, setCreds] = useState<Credentials | null>(() => getActiveCreds());
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [streams, setStreams] = useState<StreamItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');

  const [tab, setTab] = useState<ActiveTab>('live');
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);

  const [favorites, setFavorites] = useState<Set<string>>(() => getFavorites());
  const [theme, setThemeState] = useState<ThemeId>(() => getTheme());
  const [useProxy, setUseProxyState] = useState<boolean>(() => getUseVideoProxy());
  const [preferHls, setPreferHls] = useState<boolean>(true);

  const [activeItem, setActiveItem] = useState<{
    title: string;
    subtitle?: string;
    url: string;
    isLive: boolean;
    streamId?: string;
  } | null>(null);
  const [epg, setEpg] = useState<EpgItem[]>([]);

  const [seriesModal, setSeriesModal] = useState<{
    loading: boolean;
    details: SeriesDetails | null;
    selectedSeason: string;
    error: string | null;
  } | null>(null);

  const runSync = async (targetCreds: Credentials) => {
    setSyncing(true);
    setSyncStatus('Sincronizando catálogo...');
    try {
      const data = await syncCatalog(targetCreds, setSyncStatus);
      setCategories(data.categories);
      setStreams(data.streams);
      await saveCatalogCache(targetCreds.id, data.categories, data.streams);
    } catch (err: unknown) {
      setSyncStatus(err instanceof Error ? err.message : 'Erro ao sincronizar catálogo.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!creds) return;
    let cancelled = false;
    (async () => {
      const cached = await loadCatalogCache(creds.id);
      if (cancelled) return;
      if (cached && cached.streams.length > 0) {
        setCategories(cached.categories);
        setStreams(cached.streams);
      } else {
        await runSync(creds);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creds]);

  useEffect(() => {
    setSelectedCat('ALL');
    setVisibleLimit(PAGE_STEP);
  }, [tab]);

  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
  }, [selectedCat, query]);

  const tabCategories = useMemo(() => {
    if (tab === 'favorites') return [];
    return categories.filter((c) => c.type === tab);
  }, [categories, tab]);

  const filteredStreams = useMemo(() => {
    const q = normalizeSearch(query);
    return streams.filter((item) => {
      if (tab === 'favorites') {
        if (!favorites.has(`${item.type}:${item.streamId}`)) return false;
      } else {
        if (item.type !== tab) return false;
        if (!q && selectedCat !== 'ALL' && item.categoryId !== selectedCat) return false;
      }
      if (q && !item.searchName.includes(q)) return false;
      return true;
    });
  }, [streams, tab, selectedCat, query, favorites]);

  const visibleStreams = useMemo(
    () => filteredStreams.slice(0, visibleLimit),
    [filteredStreams, visibleLimit]
  );

  const toggleFavorite = (item: StreamItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const key = `${item.type}:${item.streamId}`;
    const next = new Set(favorites);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setFavorites(next);
    saveFavorites(next);
  };

  const cycleTheme = () => {
    const order: ThemeId[] = ['sky', 'amoled', 'cinema'];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setThemeState(next);
    setTheme(next);
  };

  const toggleProxy = () => {
    const next = !useProxy;
    setUseProxyState(next);
    setUseVideoProxy(next);
  };

  const openItem = async (item: StreamItem) => {
    if (!creds) return;
    if (item.type === 'series') {
      setSeriesModal({ loading: true, details: null, selectedSeason: '1', error: null });
      try {
        const details = await getSeriesDetails(creds, item.streamId);
        const firstSeason = Object.keys(details.seasons).sort((a, b) => Number(a) - Number(b))[0] || '1';
        setSeriesModal({ loading: false, details, selectedSeason: firstSeason, error: null });
      } catch (err: unknown) {
        setSeriesModal({
          loading: false,
          details: null,
          selectedSeason: '1',
          error: err instanceof Error ? err.message : 'Erro ao carregar episódios.'
        });
      }
      return;
    }

    const url = buildPlayableUrl(creds, item, preferHls);
    setActiveItem({
      title: item.name,
      url,
      isLive: item.type === 'live',
      streamId: item.streamId
    });
    setEpg([]);
    if (item.type === 'live') {
      const list = await getShortEpg(creds, item.streamId);
      setEpg(list);
    }
  };

  const playEpisode = (seriesName: string, ep: EpisodeItem) => {
    if (!creds) return;
    const url = buildPlayableUrl(creds, { streamId: ep.id, type: 'series', ext: ep.ext }, false);
    setActiveItem({
      title: `${seriesName} • T${ep.season} E${ep.episodeNum}`,
      subtitle: ep.title,
      url,
      isLive: false
    });
    setSeriesModal(null);
  };

  const handleToggleHls = () => {
    const next = !preferHls;
    setPreferHls(next);
    if (creds && activeItem?.isLive && activeItem.streamId) {
      const url = buildPlayableUrl(
        creds,
        { streamId: activeItem.streamId, type: 'live', ext: next ? 'm3u8' : 'ts' },
        next
      );
      setActiveItem({ ...activeItem, url });
    }
  };

  if (!creds) {
    return (
      <LoginModal
        onSuccess={(c) => {
          setActiveCreds(c);
          setCreds(c);
        }}
      />
    );
  }

  return (
    <div className={`min-h-screen ${THEME_BG[theme]} text-slate-100 transition-colors`}>
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-black/50 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/30 text-sky-400">
              <Tv className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold leading-tight text-white">Welington IPTV</h1>
              <p className="text-[11px] text-slate-400 truncate max-w-[160px]">{creds.label}</p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-2xl bg-white/5 p-1">
            {(
              [
                ['live', 'TV ao Vivo', Tv],
                ['vod', 'Filmes', Film],
                ['series', 'Séries', Clapperboard],
                ['favorites', 'Favoritos', Heart]
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  tab === id ? THEME_ACCENT[theme] : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative w-full max-w-[240px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar canal, filme ou série..."
                className="w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-8 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-sky-400"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              onClick={cycleTheme}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10 hover:text-white"
              title={`Tema atual: ${theme.toUpperCase()}`}
            >
              <Palette className="h-4 w-4" />
            </button>

            <button
              onClick={() => runSync(creds)}
              disabled={syncing}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
              title="Atualizar lista"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={() => {
                setActiveCreds(null);
                setCreds(null);
                setActiveItem(null);
              }}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-red-500/20 hover:text-red-300"
              title="Trocar conta"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Sync Banner */}
      {syncing && (
        <div className="bg-sky-500/15 border-b border-sky-400/20 px-4 py-2 text-center text-xs text-sky-300">
          {syncStatus}
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-[1600px] px-4 py-4">
        {/* Active Player Section */}
        {activeItem && (
          <section className="mb-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2">
                <VideoPlayer
                  title={activeItem.title}
                  subtitle={activeItem.subtitle || epg[0]?.title}
                  sourceUrl={activeItem.url}
                  isLive={activeItem.isLive}
                  useProxy={useProxy}
                  preferHls={preferHls}
                  onToggleProxy={toggleProxy}
                  onToggleHls={activeItem.isLive ? handleToggleHls : undefined}
                />
              </div>
              <div className="glass-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                      {activeItem.isLive ? 'Reproduzindo ao vivo' : 'Reproduzindo agora'}
                    </p>
                    <h3 className="mt-0.5 text-base font-bold text-white">{activeItem.title}</h3>
                    {activeItem.subtitle && (
                      <p className="text-xs text-slate-300 mt-0.5">{activeItem.subtitle}</p>
                    )}
                  </div>
                  <button
                    onClick={() => setActiveItem(null)}
                    className="rounded-lg bg-white/5 p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                    title="Fechar player"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {epg.length > 0 && (
                  <div className="space-y-2 border-t border-white/10 pt-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Guia de Programação (EPG)
                    </p>
                    {epg.map((prog, i) => (
                      <div key={i} className="rounded-xl bg-white/5 p-2.5">
                        <p className="text-xs font-semibold text-white">
                          {i === 0 ? 'Agora: ' : 'A seguir: '}
                          {prog.title}
                        </p>
                        {prog.description && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                            {prog.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="flex flex-col lg:flex-row gap-4">
          {/* Categories Sidebar */}
          {tab !== 'favorites' && (
            <aside className="lg:w-64 shrink-0">
              <div className="glass-panel rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto lg:max-h-[72vh]">
                <button
                  onClick={() => setSelectedCat('ALL')}
                  className={`shrink-0 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                    selectedCat === 'ALL'
                      ? THEME_ACCENT[theme]
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  Todas as categorias
                </button>
                {tabCategories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCat(cat.id)}
                    className={`shrink-0 truncate rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                      selectedCat === cat.id
                        ? THEME_ACCENT[theme]
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </aside>
          )}

          {/* Catalog Grid / List */}
          <section className="flex-1 min-w-0">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {filteredStreams.length.toLocaleString('pt-BR')} itens encontrados
              </p>
            </div>

            {filteredStreams.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
                Nenhum item encontrado para este filtro.
              </div>
            ) : tab === 'live' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {visibleStreams.map((item) => {
                  const isFav = favorites.has(`${item.type}:${item.streamId}`);
                  return (
                    <div
                      key={`${item.type}_${item.streamId}`}
                      onClick={() => openItem(item)}
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 hover:border-sky-400/40 hover:bg-white/[0.07] transition"
                    >
                      <div className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black/40 p-1">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt={item.name}
                            loading="lazy"
                            className="h-full w-full object-contain"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <Tv className="h-5 w-5 text-slate-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white group-hover:text-sky-300 transition">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-slate-400">TV ao Vivo</p>
                      </div>
                      <button
                        onClick={(e) => toggleFavorite(item, e)}
                        className={`rounded-lg p-1.5 transition ${
                          isFav ? 'text-rose-400' : 'text-slate-500 hover:text-white'
                        }`}
                        title="Favoritar"
                      >
                        <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
                {visibleStreams.map((item) => {
                  const isFav = favorites.has(`${item.type}:${item.streamId}`);
                  return (
                    <div
                      key={`${item.type}_${item.streamId}`}
                      onClick={() => openItem(item)}
                      className="group relative cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] hover:border-sky-400/50 hover:-translate-y-0.5 transition"
                    >
                      <div className="aspect-[2/3] w-full bg-slate-900 overflow-hidden">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt={item.name}
                            loading="lazy"
                            className="h-full w-full object-cover group-hover:scale-105 transition duration-300"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-600">
                            <Film className="h-8 w-8" />
                          </div>
                        )}
                      </div>
                      <button
                        onClick={(e) => toggleFavorite(item, e)}
                        className={`absolute right-2 top-2 rounded-full bg-black/65 p-1.5 backdrop-blur-md transition ${
                          isFav ? 'text-rose-400' : 'text-slate-200 hover:text-white'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <div className="p-2.5">
                        <p className="line-clamp-2 text-xs font-semibold text-white">{item.name}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {visibleStreams.length < filteredStreams.length && (
              <div className="mt-6 flex justify-center">
                <button
                  onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
                  className="rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition"
                >
                  Carregar mais ({(filteredStreams.length - visibleStreams.length).toLocaleString('pt-BR')} restantes)
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Series Episodes Modal */}
      {seriesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setSeriesModal(null)}
        >
          <div
            className="glass-panel max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {seriesModal.loading ? (
              <div className="py-12 text-center text-sm text-slate-300">Carregando episódios...</div>
            ) : seriesModal.error || !seriesModal.details ? (
              <div className="py-8 text-center text-sm text-red-300">
                {seriesModal.error || 'Não foi possível carregar a série.'}
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex gap-4">
                    {seriesModal.details.cover && (
                      <img
                        src={seriesModal.details.cover}
                        alt={seriesModal.details.name}
                        className="h-28 w-20 rounded-xl object-cover shrink-0"
                      />
                    )}
                    <div>
                      <h2 className="text-lg font-bold text-white">{seriesModal.details.name}</h2>
                      {seriesModal.details.genre && (
                        <p className="text-xs text-sky-400 mt-0.5">{seriesModal.details.genre}</p>
                      )}
                      {seriesModal.details.plot && (
                        <p className="mt-2 line-clamp-3 text-xs text-slate-300">
                          {seriesModal.details.plot}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSeriesModal(null)}
                    className="rounded-lg bg-white/5 p-1.5 text-slate-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  {Object.keys(seriesModal.details.seasons)
                    .sort((a, b) => Number(a) - Number(b))
                    .map((season) => (
                      <button
                        key={season}
                        onClick={() =>
                          setSeriesModal({ ...seriesModal, selectedSeason: season })
                        }
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          seriesModal.selectedSeason === season
                            ? THEME_ACCENT[theme]
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        Temporada {season}
                      </button>
                    ))}
                </div>

                <div className="mt-4 space-y-2">
                  {(seriesModal.details.seasons[seriesModal.selectedSeason] || []).map((ep) => (
                    <button
                      key={ep.id}
                      onClick={() => playEpisode(seriesModal.details!.name, ep)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-left hover:border-sky-400/40 hover:bg-white/10 transition"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          E{ep.episodeNum} • {ep.title}
                        </p>
                        {ep.plot && (
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{ep.plot}</p>
                        )}
                      </div>
                      <Play className="h-4 w-4 shrink-0 text-sky-400" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
