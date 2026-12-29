import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Clapperboard,
  Film,
  Heart,
  LogOut,
  Menu,
  Palette,
  Play,
  Radio,
  RefreshCw,
  Search,
  Star,
  Tv,
  X
} from 'lucide-react';
import type {
  CategoryItem,
  Credentials,
  EpgItem,
  EpisodeItem,
  SeriesDetails,
  StreamItem,
  StreamType,
  ThemeId
} from './types';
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
import { SmartImage } from './components/SmartImage';

type ActiveTab = StreamType | 'favorites';
type FavFilter = 'all' | StreamType;

const PAGE_STEP = 120;

const THEME_CONFIG: Record<
  ThemeId,
  {
    bg: string;
    accentBg: string;
    accentText: string;
    accentBar: string;
    accentRing: string;
    label: string;
  }
> = {
  sky: {
    bg: 'bg-[#060b16]',
    accentBg: 'bg-sky-500 text-slate-950',
    accentText: 'text-sky-400',
    accentBar: 'bg-sky-400',
    accentRing: 'border-sky-400/50 bg-sky-500/10',
    label: 'Sky'
  },
  amoled: {
    bg: 'bg-black',
    accentBg: 'bg-white text-black',
    accentText: 'text-white',
    accentBar: 'bg-white',
    accentRing: 'border-white/50 bg-white/10',
    label: 'AMOLED'
  },
  cinema: {
    bg: 'bg-[#0d0709]',
    accentBg: 'bg-red-600 text-white',
    accentText: 'text-red-400',
    accentBar: 'bg-red-500',
    accentRing: 'border-red-500/50 bg-red-600/15',
    label: 'Cinema'
  }
};

export function App() {
  const [creds, setCreds] = useState<Credentials | null>(() => getActiveCreds());
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [streams, setStreams] = useState<StreamItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');

  const [tab, setTab] = useState<ActiveTab>('live');
  const [favFilter, setFavFilter] = useState<FavFilter>('all');
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [catSearch, setCatSearch] = useState('');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [mobileCatsOpen, setMobileCatsOpen] = useState(false);

  const [favorites, setFavorites] = useState<Set<string>>(() => getFavorites());
  const [theme, setThemeState] = useState<ThemeId>(() => getTheme());
  const [useLiveProxy, setUseLiveProxy] = useState<boolean>(true);
  const [useVodProxy, setUseVodProxy] = useState<boolean>(() => getUseVideoProxy());
  const [preferHls, setPreferHls] = useState<boolean>(true);

  // Live TV pinned channel
  const [activeLive, setActiveLive] = useState<{
    item: StreamItem;
    url: string;
  } | null>(null);
  const [epg, setEpg] = useState<EpgItem[]>([]);

  // Cinema Modal player for VOD & Series episodes
  const [vodPlayer, setVodPlayer] = useState<{
    title: string;
    subtitle?: string;
    url: string;
  } | null>(null);

  // Series Detail Modal
  const [seriesModal, setSeriesModal] = useState<{
    loading: boolean;
    details: SeriesDetails | null;
    selectedSeason: string;
    error: string | null;
  } | null>(null);

  const themeCfg = THEME_CONFIG[theme];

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
    setCatSearch('');
    setVisibleLimit(PAGE_STEP);
    setMobileCatsOpen(false);
  }, [tab]);

  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
  }, [selectedCat, query, favFilter]);

  // Precompute counts per category for fast rendering
  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of streams) {
      const key = `${s.type}:${s.categoryId}`;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [streams]);

  const tabCounts = useMemo(() => {
    let live = 0;
    let vod = 0;
    let series = 0;
    for (const s of streams) {
      if (s.type === 'live') live++;
      else if (s.type === 'vod') vod++;
      else if (s.type === 'series') series++;
    }
    return { live, vod, series, favorites: favorites.size };
  }, [streams, favorites]);

  const tabCategories = useMemo(() => {
    if (tab === 'favorites') return [];
    const cq = normalizeSearch(catSearch);
    return categories.filter((c) => {
      if (c.type !== tab) return false;
      if (cq && !normalizeSearch(c.name).includes(cq)) return false;
      return true;
    });
  }, [categories, tab, catSearch]);

  const filteredStreams = useMemo(() => {
    const q = normalizeSearch(query);
    return streams.filter((item) => {
      if (tab === 'favorites') {
        if (!favorites.has(`${item.type}:${item.streamId}`)) return false;
        if (favFilter !== 'all' && item.type !== favFilter) return false;
      } else {
        if (item.type !== tab) return false;
        if (!q && selectedCat !== 'ALL' && item.categoryId !== selectedCat) return false;
      }
      if (q && !item.searchName.includes(q)) return false;
      return true;
    });
  }, [streams, tab, favFilter, selectedCat, query, favorites]);

  const visibleStreams = useMemo(
    () => filteredStreams.slice(0, visibleLimit),
    [filteredStreams, visibleLimit]
  );

  const activeCategoryName = useMemo(() => {
    if (tab === 'favorites') return 'Meus Favoritos';
    if (query.trim()) return `Resultados para "${query.trim()}"`;
    if (selectedCat === 'ALL') {
      return tab === 'live' ? 'Todos os Canais' : tab === 'vod' ? 'Todos os Filmes' : 'Todas as Séries';
    }
    return categories.find((c) => c.type === tab && c.id === selectedCat)?.name || 'Categoria';
  }, [tab, query, selectedCat, categories]);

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

  const toggleLiveProxy = () => setUseLiveProxy((v) => !v);
  const toggleVodProxy = () => {
    const next = !useVodProxy;
    setUseVodProxy(next);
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

    if (item.type === 'live') {
      const url = buildPlayableUrl(creds, item, preferHls);
      setActiveLive({ item, url });
      setEpg([]);
      if (tab !== 'live') setTab('live');
      const list = await getShortEpg(creds, item.streamId);
      setEpg(list);
      return;
    }

    // VOD Movie -> open Cinema Modal Player
    const url = buildPlayableUrl(creds, item, false);
    setVodPlayer({
      title: item.name,
      subtitle: 'Filme',
      url
    });
  };

  const playEpisode = (seriesName: string, ep: EpisodeItem) => {
    if (!creds) return;
    const url = buildPlayableUrl(creds, { streamId: ep.id, type: 'series', ext: ep.ext }, false);
    setSeriesModal(null);
    setVodPlayer({
      title: seriesName,
      subtitle: `Temporada ${ep.season} • Episódio ${ep.episodeNum} — ${ep.title}`,
      url
    });
  };

  const handleToggleHls = () => {
    const next = !preferHls;
    setPreferHls(next);
    if (creds && activeLive) {
      const url = buildPlayableUrl(creds, activeLive.item, next);
      setActiveLive({ ...activeLive, url });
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
    <div className={`flex h-screen flex-col overflow-hidden ${themeCfg.bg} text-slate-100 transition-colors`}>
      {/* Fixed Top Navigation Bar */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-black/60 px-3 sm:px-5 backdrop-blur-xl">
        {/* Brand + Mobile Categories Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          {tab !== 'favorites' && (
            <button
              onClick={() => setMobileCatsOpen((o) => !o)}
              className="lg:hidden rounded-lg bg-white/5 p-2 text-slate-200 hover:bg-white/10"
              title="Categorias"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/30 text-sky-400">
            <Tv className="h-4 w-4" />
          </div>
          <div className="hidden md:block leading-tight">
            <h1 className="text-sm font-bold tracking-tight text-white">Welington IPTV</h1>
            <p className="text-[10px] text-slate-400 truncate max-w-[130px]">{creds.label}</p>
          </div>
        </div>

        {/* Center Tabs */}
        <nav className="flex items-center gap-1 rounded-xl bg-white/[0.06] p-1 border border-white/[0.06]">
          {(
            [
              ['live', 'TV ao Vivo', Tv],
              ['vod', 'Filmes', Film],
              ['series', 'Séries', Clapperboard],
              ['favorites', 'Favoritos', Heart]
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition ${
                  active ? themeCfg.accentBg : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Search & Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div className="relative w-32 sm:w-52 md:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar..."
              className="w-full rounded-xl border border-white/10 bg-white/[0.06] pl-8 pr-7 py-1.5 text-xs text-white placeholder-slate-400 outline-none focus:border-sky-400/70"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2 top-2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={cycleTheme}
            className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/10 hover:text-white"
            title="Alternar tema"
          >
            <Palette className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{themeCfg.label}</span>
          </button>

          <button
            onClick={() => runSync(creds)}
            disabled={syncing}
            className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
            title="Atualizar catálogo"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => {
              setActiveCreds(null);
              setCreds(null);
              setActiveLive(null);
              setVodPlayer(null);
            }}
            className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-300 hover:bg-red-500/20 hover:text-red-300"
            title="Trocar conta"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Sync Progress Bar */}
      {syncing && (
        <div className="shrink-0 bg-sky-500/15 border-b border-sky-400/20 px-4 py-1.5 text-center text-xs font-medium text-sky-300">
          {syncStatus}
        </div>
      )}

      {/* Main 100vh Workspace */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Categories Sidebar (Desktop fixed left, Mobile slide-over) */}
        {tab !== 'favorites' && (
          <>
            {mobileCatsOpen && (
              <div
                className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs lg:hidden"
                onClick={() => setMobileCatsOpen(false)}
              />
            )}
            <aside
              className={`${
                mobileCatsOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
              } fixed inset-y-14 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-white/10 bg-[#080e1c]/95 backdrop-blur-xl transition-transform duration-200 lg:static lg:inset-auto lg:bg-black/25`}
            >
              <div className="p-2.5 border-b border-white/10">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={catSearch}
                    onChange={(e) => setCatSearch(e.target.value)}
                    placeholder="Filtrar categorias..."
                    className="w-full rounded-lg border border-white/10 bg-white/[0.05] pl-8 pr-2.5 py-1.5 text-[11px] text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                <button
                  onClick={() => {
                    setSelectedCat('ALL');
                    setMobileCatsOpen(false);
                  }}
                  className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                    selectedCat === 'ALL'
                      ? 'bg-white/10 text-white'
                      : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {selectedCat === 'ALL' && (
                    <span className={`absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full ${themeCfg.accentBar}`} />
                  )}
                  <span className="truncate">Todas as categorias</span>
                  <span className="ml-2 text-[10px] text-slate-400">
                    {(tab === 'live' ? tabCounts.live : tab === 'vod' ? tabCounts.vod : tabCounts.series).toLocaleString('pt-BR')}
                  </span>
                </button>

                {tabCategories.map((cat) => {
                  const isActive = selectedCat === cat.id;
                  const count = categoryCounts.get(`${cat.type}:${cat.id}`) || 0;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => {
                        setSelectedCat(cat.id);
                        setMobileCatsOpen(false);
                      }}
                      className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                        isActive
                          ? 'bg-white/10 font-semibold text-white'
                          : 'font-medium text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                      }`}
                    >
                      {isActive && (
                        <span className={`absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full ${themeCfg.accentBar}`} />
                      )}
                      <span className="truncate">{cat.name}</span>
                      <span className="ml-2 shrink-0 text-[10px] text-slate-500">{count}</span>
                    </button>
                  );
                })}
              </div>
            </aside>
          </>
        )}

        {/* LIVE TV MODE: TiviMate 2-Pane (Channel List + Pinned Player Stage) */}
        {tab === 'live' ? (
          <div className="flex flex-1 min-w-0 flex-col-reverse lg:flex-row overflow-hidden">
            {/* Middle Column: Channel List */}
            <section className="flex flex-1 lg:flex-none lg:w-[340px] xl:w-[380px] flex-col border-r border-white/10 bg-black/15 min-h-0">
              <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5 shrink-0">
                <h2 className="truncate text-xs font-bold uppercase tracking-wider text-slate-300">
                  {activeCategoryName}
                </h2>
                <span className="ml-2 shrink-0 rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                  {filteredStreams.length.toLocaleString('pt-BR')}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredStreams.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    Nenhum canal encontrado.
                  </div>
                ) : (
                  <>
                    {visibleStreams.map((item, idx) => {
                      const isFav = favorites.has(`${item.type}:${item.streamId}`);
                      const isPlaying = activeLive?.item.streamId === item.streamId;
                      return (
                        <div
                          key={`${item.type}_${item.streamId}`}
                          onClick={() => openItem(item)}
                          className={`group relative flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 transition ${
                            isPlaying
                              ? themeCfg.accentRing
                              : 'border-transparent hover:border-white/10 hover:bg-white/[0.05]'
                          }`}
                        >
                          {isPlaying && (
                            <span className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${themeCfg.accentBar}`} />
                          )}
                          <span className="w-6 shrink-0 text-right text-[10px] font-mono text-slate-500">
                            {idx + 1}
                          </span>
                          <div className="h-9 w-12 shrink-0 overflow-hidden rounded-lg bg-black/50 p-0.5 border border-white/[0.06]">
                            <SmartImage src={item.iconUrl} alt={item.name} type="live" fit="contain" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`truncate text-xs font-semibold ${isPlaying ? 'text-white' : 'text-slate-200 group-hover:text-white'}`}>
                              {item.name}
                            </p>
                            {isPlaying && (
                              <p className={`text-[10px] font-medium ${themeCfg.accentText}`}>
                                Reproduzindo agora
                              </p>
                            )}
                          </div>
                          <button
                            onClick={(e) => toggleFavorite(item, e)}
                            className={`rounded-lg p-1.5 transition ${
                              isFav ? 'text-rose-400' : 'text-slate-600 opacity-70 hover:opacity-100 hover:text-white'
                            }`}
                            title="Favoritar"
                          >
                            <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      );
                    })}

                    {visibleStreams.length < filteredStreams.length && (
                      <button
                        onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
                        className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
                      >
                        Carregar mais ({(filteredStreams.length - visibleStreams.length).toLocaleString('pt-BR')})
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* Right Column: Pinned Live Player + EPG */}
            <section className="flex-none lg:flex-1 flex flex-col overflow-y-auto p-3 sm:p-5 bg-[radial-gradient(ellipse_at_top,_rgba(14,165,233,0.08),_transparent_65%)]">
              {activeLive ? (
                <div className="mx-auto w-full max-w-4xl space-y-4">
                  <VideoPlayer
                    title={activeLive.item.name}
                    subtitle={epg[0]?.title}
                    sourceUrl={activeLive.url}
                    isLive={true}
                    useProxy={useLiveProxy}
                    preferHls={preferHls}
                    onToggleProxy={toggleLiveProxy}
                    onToggleHls={handleToggleHls}
                  />

                  {/* EPG & Channel Details Panel */}
                  <div className="glass-panel rounded-2xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-14 shrink-0 overflow-hidden rounded-xl bg-black/50 p-1 border border-white/10">
                          <SmartImage src={activeLive.item.iconUrl} alt={activeLive.item.name} type="live" fit="contain" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm sm:text-base font-bold text-white">
                            {activeLive.item.name}
                          </h3>
                          <p className="text-[11px] text-slate-400">
                            Modo {preferHls ? 'HLS (.m3u8)' : 'MPEG-TS (.ts)'} • {useLiveProxy ? 'Proxy Edge Ativo' : 'Conexão Direta'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {epg.length > 0 && (
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-white/10 pt-3">
                        {epg.slice(0, 2).map((prog, i) => (
                          <div key={i} className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3">
                            <p className={`text-[10px] font-bold uppercase tracking-wider ${i === 0 ? themeCfg.accentText : 'text-slate-400'}`}>
                              {i === 0 ? 'Passando agora' : 'A seguir'}
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-white">{prog.title}</p>
                            {prog.description && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">{prog.description}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white/[0.04] border border-white/10 text-sky-400">
                    <Radio className="h-8 w-8" />
                  </div>
                  <h2 className="mt-4 text-base font-bold text-white">Escolha um canal na lista</h2>
                  <p className="mt-1 max-w-sm text-xs text-slate-400">
                    Selecione qualquer canal ao lado para iniciar a reprodução ao vivo com guia de programação.
                  </p>
                </div>
              )}
            </section>
          </div>
        ) : (
          /* MOVIES / SERIES / FAVORITES MODE: Netflix / Max Poster Catalog */
          <section className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-[1440px]">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                    {activeCategoryName}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {filteredStreams.length.toLocaleString('pt-BR')} títulos disponíveis
                  </p>
                </div>

                {tab === 'favorites' && (
                  <div className="flex items-center gap-1.5 rounded-xl bg-white/5 p-1 border border-white/10">
                    {(
                      [
                        ['all', 'Todos'],
                        ['live', 'TV'],
                        ['vod', 'Filmes'],
                        ['series', 'Séries']
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setFavFilter(id)}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                          favFilter === id ? themeCfg.accentBg : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredStreams.length === 0 ? (
                <div className="glass-panel rounded-2xl p-12 text-center text-sm text-slate-400">
                  {tab === 'favorites'
                    ? 'Você ainda não favoritou nenhum canal, filme ou série.'
                    : 'Nenhum título encontrado para este filtro.'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
                    {visibleStreams.map((item) => {
                      const isFav = favorites.has(`${item.type}:${item.streamId}`);
                      const hasRating = item.rating && item.rating !== '0' && item.rating !== '0.0';
                      return (
                        <div
                          key={`${item.type}_${item.streamId}`}
                          onClick={() => openItem(item)}
                          className="group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] transition duration-200 hover:-translate-y-1 hover:border-sky-400/50 hover:shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
                        >
                          <div className="relative aspect-[2/3] w-full overflow-hidden bg-slate-900">
                            <SmartImage
                              src={item.iconUrl}
                              alt={item.name}
                              type={item.type}
                              fit={item.type === 'live' ? 'contain' : 'cover'}
                              className="transition duration-300 group-hover:scale-105"
                            />

                            {/* Hover Play Overlay */}
                            <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500 text-slate-950 shadow-lg">
                                <Play className="h-5 w-5 fill-current ml-0.5" />
                              </div>
                            </div>

                            {hasRating && (
                              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-lg bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 backdrop-blur-md">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                {item.rating}
                              </span>
                            )}

                            <button
                              onClick={(e) => toggleFavorite(item, e)}
                              className={`absolute right-2 top-2 rounded-full bg-black/70 p-1.5 backdrop-blur-md transition ${
                                isFav ? 'text-rose-400' : 'text-slate-200 hover:text-white'
                              }`}
                              title="Favoritar"
                            >
                              <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          </div>

                          <div className="p-2.5">
                            <p className="line-clamp-2 text-xs font-semibold leading-snug text-slate-100 group-hover:text-white">
                              {item.name}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {visibleStreams.length < filteredStreams.length && (
                    <div className="mt-8 flex justify-center">
                      <button
                        onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
                        className="rounded-xl border border-white/10 bg-white/5 px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition"
                      >
                        Carregar mais ({(filteredStreams.length - visibleStreams.length).toLocaleString('pt-BR')} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Cinema VOD / Episode Modal Player */}
      {vodPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 sm:p-6 backdrop-blur-md"
          onClick={() => setVodPlayer(null)}
        >
          <div
            className="w-full max-w-5xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="min-w-0">
                <h2 className="truncate text-base sm:text-lg font-bold text-white">{vodPlayer.title}</h2>
                {vodPlayer.subtitle && (
                  <p className="truncate text-xs text-slate-400">{vodPlayer.subtitle}</p>
                )}
              </div>
              <button
                onClick={() => setVodPlayer(null)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
              >
                <X className="h-4 w-4" />
                Fechar
              </button>
            </div>

            <VideoPlayer
              title={vodPlayer.title}
              subtitle={vodPlayer.subtitle}
              sourceUrl={vodPlayer.url}
              isLive={false}
              useProxy={useVodProxy}
              preferHls={false}
              onToggleProxy={toggleVodProxy}
            />
          </div>
        </div>
      )}

      {/* Series Detail & Episodes Modal */}
      {seriesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setSeriesModal(null)}
        >
          <div
            className="glass-panel flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {seriesModal.loading ? (
              <div className="flex flex-col items-center justify-center py-16">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                <p className="mt-3 text-xs text-slate-300">Carregando episódios...</p>
              </div>
            ) : seriesModal.error || !seriesModal.details ? (
              <div className="p-8 text-center">
                <p className="text-sm text-red-300">{seriesModal.error || 'Não foi possível carregar a série.'}</p>
                <button
                  onClick={() => setSeriesModal(null)}
                  className="mt-4 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white"
                >
                  Fechar
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
                  <div className="flex gap-4 min-w-0">
                    <div className="h-28 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-900 border border-white/10">
                      <SmartImage src={seriesModal.details.cover} alt={seriesModal.details.name} type="series" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-white leading-tight">{seriesModal.details.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        {seriesModal.details.rating && (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                            <Star className="h-3 w-3 fill-current" />
                            {seriesModal.details.rating}
                          </span>
                        )}
                        {seriesModal.details.genre && (
                          <span className="text-sky-400">{seriesModal.details.genre}</span>
                        )}
                      </div>
                      {seriesModal.details.plot && (
                        <p className="mt-2 line-clamp-3 text-xs text-slate-300 leading-relaxed">
                          {seriesModal.details.plot}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSeriesModal(null)}
                    className="rounded-xl bg-white/5 p-2 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Season Pills */}
                <div className="flex flex-wrap gap-1.5 border-b border-white/10 px-5 py-3 bg-black/20">
                  {Object.keys(seriesModal.details.seasons)
                    .sort((a, b) => Number(a) - Number(b))
                    .map((season) => (
                      <button
                        key={season}
                        onClick={() => setSeriesModal({ ...seriesModal, selectedSeason: season })}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          seriesModal.selectedSeason === season
                            ? themeCfg.accentBg
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        Temporada {season}
                      </button>
                    ))}
                </div>

                {/* Episodes List */}
                <div className="flex-1 overflow-y-auto p-4 space-y-2">
                  {(seriesModal.details.seasons[seriesModal.selectedSeason] || []).map((ep) => (
                    <button
                      key={ep.id}
                      onClick={() => playEpisode(seriesModal.details!.name, ep)}
                      className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3 text-left hover:border-sky-400/40 hover:bg-white/[0.08] transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-xs font-bold text-sky-400 group-hover:bg-sky-500 group-hover:text-slate-950 transition">
                          {ep.episodeNum}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">{ep.title}</p>
                          {ep.plot && (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{ep.plot}</p>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-400 transition" />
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
