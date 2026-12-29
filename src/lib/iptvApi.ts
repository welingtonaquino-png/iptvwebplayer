import type { CategoryItem, Credentials, EpgItem, EpisodeItem, SeriesDetails, StreamItem, StreamType } from '../types';
import { normalizeSearch } from './storage';

function cleanServer(creds: Credentials): string {
  const trimmed = creds.serverUrl.trim();
  return creds.mode === 'm3u' ? trimmed : trimmed.replace(/\/+$/, '');
}

function buildXtreamApiUrl(creds: Credentials, action?: string, extra = ''): string {
  const base = `${cleanServer(creds)}/player_api.php?username=${encodeURIComponent(
    creds.username.trim()
  )}&password=${encodeURIComponent(creds.password.trim())}`;
  return action ? `${base}&action=${action}${extra}` : base;
}

export function proxiedUrl(url: string, rewriteHls = false): string {
  return `/api/proxy?${rewriteHls ? 'rewrite=1&' : ''}url=${encodeURIComponent(url)}`;
}

export function edgeStreamUrl(url: string, rewriteHls = false): string {
  return `/api/stream?${rewriteHls ? 'rewrite=1&' : ''}url=${encodeURIComponent(url)}`;
}

async function readErrorDetail(resp: Response): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: string; hint?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore non-json error body
  }
  return `Erro HTTP ${resp.status} ao consultar servidor`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const resp = await fetch(proxiedUrl(url));
  if (!resp.ok) {
    const detail = await readErrorDetail(resp);
    // Fallback: try direct browser fetch if server allows CORS
    try {
      const direct = await fetch(url);
      if (direct.ok) return (await direct.json()) as T;
    } catch {
      // ignore CORS/mixed-content direct error and throw proxy detail
    }
    throw new Error(detail);
  }
  return (await resp.json()) as T;
}

export async function authenticate(creds: Credentials): Promise<string> {
  if (creds.mode === 'm3u') {
    const resp = await fetch(proxiedUrl(cleanServer(creds)));
    if (!resp.ok) throw new Error(await readErrorDetail(resp));
    const text = await resp.text();
    if (!text.includes('#EXTM3U') && !text.includes('#EXTINF')) {
      throw new Error('A URL informada não parece ser uma lista M3U válida.');
    }
    return 'Lista M3U';
  }

  const data = await fetchJson<{ user_info?: { auth?: number; status?: string } }>(
    buildXtreamApiUrl(creds)
  );
  if (!data.user_info || Number(data.user_info.auth) !== 1) {
    throw new Error('Usuário ou senha inválidos no servidor Xtream.');
  }
  return data.user_info.status || 'Active';
}

function extractM3uAttr(line: string, attr: string): string {
  const re = new RegExp(`${attr}="([^"]*)"`, 'i');
  const m = line.match(re);
  return m ? m[1].trim() : '';
}

function parseM3u(text: string): { categories: CategoryItem[]; streams: StreamItem[] } {
  const lines = text.split(/\r?\n/);
  const categories: CategoryItem[] = [];
  const seenCats = new Set<string>();
  const streams: StreamItem[] = [];

  let pendingName = '';
  let pendingGroup = 'Geral';
  let pendingLogo = '';
  let hasExtInf = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.toUpperCase().startsWith('#EXTINF')) {
      pendingLogo = extractM3uAttr(line, 'tvg-logo');
      pendingGroup = extractM3uAttr(line, 'group-title') || 'Geral';
      const comma = line.lastIndexOf(',');
      pendingName =
        comma >= 0 && comma + 1 < line.length
          ? line.slice(comma + 1).trim()
          : extractM3uAttr(line, 'tvg-name') || 'Canal';
      hasExtInf = true;
    } else if (!line.startsWith('#') && (line.startsWith('http://') || line.startsWith('https://'))) {
      const name = hasExtInf && pendingName ? pendingName : `Canal ${streams.length + 1}`;
      const lower = line.toLowerCase();
      const isVod =
        lower.endsWith('.mp4') ||
        lower.endsWith('.mkv') ||
        lower.endsWith('.avi') ||
        lower.includes('/movie/') ||
        pendingGroup.toLowerCase().includes('filme') ||
        pendingGroup.toLowerCase().includes('vod');
      const type: StreamType = isVod ? 'vod' : 'live';
      const catName = hasExtInf ? pendingGroup : 'Geral';
      const catId = `m3u_${type}_${catName.toLowerCase()}`;

      if (!seenCats.has(catId)) {
        seenCats.add(catId);
        categories.push({ id: catId, type, name: catName });
      }

      const ext = lower.endsWith('.mkv')
        ? 'mkv'
        : lower.endsWith('.mp4')
          ? 'mp4'
          : lower.endsWith('.m3u8')
            ? 'm3u8'
            : 'ts';

      streams.push({
        streamId: line,
        type,
        name,
        searchName: normalizeSearch(name),
        categoryId: catId,
        iconUrl: pendingLogo,
        ext
      });

      hasExtInf = false;
      pendingName = '';
      pendingLogo = '';
    }
  }

  return { categories, streams };
}

export async function syncCatalog(
  creds: Credentials,
  onProgress: (msg: string) => void
): Promise<{ categories: CategoryItem[]; streams: StreamItem[] }> {
  if (creds.mode === 'm3u') {
    onProgress('Baixando lista M3U...');
    const resp = await fetch(proxiedUrl(cleanServer(creds)));
    if (!resp.ok) throw new Error(`Erro HTTP ${resp.status} ao baixar M3U`);
    const text = await resp.text();
    onProgress('Processando canais da lista M3U...');
    return parseM3u(text);
  }

  const categories: CategoryItem[] = [];
  const streams: StreamItem[] = [];

  onProgress('Carregando categorias...');
  const [liveCats, vodCats, seriesCats] = await Promise.all([
    fetchJson<Array<{ category_id: string; category_name: string }>>(
      buildXtreamApiUrl(creds, 'get_live_categories')
    ).catch(() => []),
    fetchJson<Array<{ category_id: string; category_name: string }>>(
      buildXtreamApiUrl(creds, 'get_vod_categories')
    ).catch(() => []),
    fetchJson<Array<{ category_id: string; category_name: string }>>(
      buildXtreamApiUrl(creds, 'get_series_categories')
    ).catch(() => [])
  ]);

  for (const c of liveCats) {
    if (c.category_id && c.category_name) {
      categories.push({ id: String(c.category_id), type: 'live', name: c.category_name });
    }
  }
  for (const c of vodCats) {
    if (c.category_id && c.category_name) {
      categories.push({ id: String(c.category_id), type: 'vod', name: c.category_name });
    }
  }
  for (const c of seriesCats) {
    if (c.category_id && c.category_name) {
      categories.push({ id: String(c.category_id), type: 'series', name: c.category_name });
    }
  }

  onProgress('Carregando canais de TV ao vivo...');
  const liveList = await fetchJson<
    Array<{ stream_id: number | string; name: string; category_id?: string; stream_icon?: string }>
  >(buildXtreamApiUrl(creds, 'get_live_streams')).catch(() => []);

  for (const s of liveList) {
    const name = s.name || 'Canal';
    streams.push({
      streamId: String(s.stream_id),
      type: 'live',
      name,
      searchName: normalizeSearch(name),
      categoryId: String(s.category_id || ''),
      iconUrl: s.stream_icon || '',
      ext: 'm3u8'
    });
  }

  onProgress('Carregando catálogo de filmes...');
  const vodList = await fetchJson<
    Array<{
      stream_id: number | string;
      name: string;
      category_id?: string;
      stream_icon?: string;
      container_extension?: string;
      rating?: string | number;
    }>
  >(buildXtreamApiUrl(creds, 'get_vod_streams')).catch(() => []);

  for (const s of vodList) {
    const name = s.name || 'Filme';
    streams.push({
      streamId: String(s.stream_id),
      type: 'vod',
      name,
      searchName: normalizeSearch(name),
      categoryId: String(s.category_id || ''),
      iconUrl: s.stream_icon || '',
      ext: s.container_extension || 'mp4',
      rating: s.rating ? String(s.rating) : undefined
    });
  }

  onProgress('Carregando catálogo de séries...');
  const seriesList = await fetchJson<
    Array<{
      series_id: number | string;
      name: string;
      category_id?: string;
      cover?: string;
      rating?: string | number;
    }>
  >(buildXtreamApiUrl(creds, 'get_series')).catch(() => []);

  for (const s of seriesList) {
    const name = s.name || 'Série';
    streams.push({
      streamId: String(s.series_id),
      type: 'series',
      name,
      searchName: normalizeSearch(name),
      categoryId: String(s.category_id || ''),
      iconUrl: s.cover || '',
      ext: 'mp4',
      rating: s.rating ? String(s.rating) : undefined
    });
  }

  return { categories, streams };
}

export async function getSeriesDetails(creds: Credentials, seriesId: string): Promise<SeriesDetails> {
  const data = await fetchJson<{
    info?: { name?: string; cover?: string; plot?: string; genre?: string; rating?: string | number };
    episodes?: Record<
      string,
      Array<{
        id: string | number;
        episode_num?: number | string;
        title?: string;
        container_extension?: string;
        info?: { plot?: string; movie_image?: string };
      }>
    >;
  }>(buildXtreamApiUrl(creds, 'get_series_info', `&series_id=${encodeURIComponent(seriesId)}`));

  const seasons: Record<string, EpisodeItem[]> = {};
  const rawEps = data.episodes || {};
  for (const [seasonKey, eps] of Object.entries(rawEps)) {
    if (!Array.isArray(eps)) continue;
    seasons[seasonKey] = eps.map((ep, idx) => ({
      id: String(ep.id),
      episodeNum: Number(ep.episode_num) || idx + 1,
      title: ep.title || `Episódio ${idx + 1}`,
      season: Number(seasonKey) || 1,
      ext: ep.container_extension || 'mp4',
      plot: ep.info?.plot,
      cover: ep.info?.movie_image
    }));
  }

  return {
    name: data.info?.name || 'Série',
    cover: data.info?.cover || '',
    plot: data.info?.plot || '',
    genre: data.info?.genre || '',
    rating: data.info?.rating ? String(data.info.rating) : '',
    seasons
  };
}

function decodeBase64Utf8(value: string): string {
  try {
    const bin = atob(value);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return value;
  }
}

export async function getShortEpg(creds: Credentials, streamId: string): Promise<EpgItem[]> {
  if (creds.mode === 'm3u') return [];
  try {
    const data = await fetchJson<{
      epg_listings?: Array<{ title?: string; description?: string; start?: string; end?: string }>;
    }>(buildXtreamApiUrl(creds, 'get_short_epg', `&stream_id=${encodeURIComponent(streamId)}&limit=2`));

    return (data.epg_listings || []).map((item) => ({
      title: decodeBase64Utf8(item.title || ''),
      description: decodeBase64Utf8(item.description || ''),
      start: item.start || '',
      stop: item.end || ''
    }));
  } catch {
    return [];
  }
}

export function buildPlayableUrl(
  creds: Credentials,
  item: { streamId: string; type: StreamType; ext: string },
  preferHls: boolean
): string {
  if (item.streamId.startsWith('http://') || item.streamId.startsWith('https://')) {
    if (item.type === 'live') {
      if (preferHls && item.streamId.toLowerCase().endsWith('.ts')) {
        return item.streamId.slice(0, -3) + '.m3u8';
      }
      if (!preferHls && item.streamId.toLowerCase().endsWith('.m3u8')) {
        return item.streamId.slice(0, -5) + '.ts';
      }
    }
    return item.streamId;
  }
  const base = cleanServer(creds);
  const u = encodeURIComponent(creds.username.trim());
  const p = encodeURIComponent(creds.password.trim());

  if (item.type === 'live') {
    const ext = preferHls ? 'm3u8' : 'ts';
    return `${base}/live/${u}/${p}/${item.streamId}.${ext}`;
  }
  if (item.type === 'vod') {
    const ext = item.ext || 'mp4';
    return `${base}/movie/${u}/${p}/${item.streamId}.${ext}`;
  }
  const ext = item.ext || 'mp4';
  return `${base}/series/${u}/${p}/${item.streamId}.${ext}`;
}
