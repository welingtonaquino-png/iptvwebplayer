export const config = {
  runtime: 'edge'
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type',
  'Cache-Control': 'no-store'
};

function rewriteM3u8(body: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
          try {
            const abs = new URL(uri, base).toString();
            return `URI="/api/stream?rewrite=1&url=${encodeURIComponent(abs)}"`;
          } catch {
            return `URI="${uri}"`;
          }
        });
      }
      try {
        const abs = new URL(trimmed, base).toString();
        const isSubPlaylist = abs.toLowerCase().includes('.m3u8');
        return `/api/stream?${isSubPlaylist ? 'rewrite=1&' : ''}url=${encodeURIComponent(abs)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(req.url);
  const rawUrl = reqUrl.searchParams.get('url');
  const shouldRewrite = reqUrl.searchParams.get('rewrite') === '1';

  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
    return new Response(JSON.stringify({ error: 'Parâmetro url inválido.' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }

  const headers = new Headers({
    'User-Agent': 'IPTVSmartersPro',
    'Accept': '*/*'
  });
  const range = req.headers.get('range');
  if (range) headers.set('Range', range);

  try {
    const upstream = await fetch(rawUrl, {
      method: 'GET',
      headers,
      redirect: 'follow'
    });

    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `Servidor IPTV retornou HTTP ${upstream.status}` }),
        {
          status: upstream.status,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        }
      );
    }

    const finalUrl = upstream.url || rawUrl;
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';

    if (shouldRewrite) {
      const text = await upstream.text();
      if (text.trimStart().startsWith('#EXTM3U')) {
        const rewritten = rewriteM3u8(text, finalUrl);
        return new Response(rewritten, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8'
          }
        });
      }
      // Server returned non-M3U8 content despite .m3u8 request
      return new Response(text, {
        status: upstream.status,
        headers: { ...CORS_HEADERS, 'Content-Type': contentType }
      });
    }

    // Stream raw video bytes directly (zero 4.5MB buffering limit on Edge)
    const outHeaders = new Headers(CORS_HEADERS);
    outHeaders.set('Content-Type', contentType);
    const cl = upstream.headers.get('content-length');
    const cr = upstream.headers.get('content-range');
    if (cl) outHeaders.set('Content-Length', cl);
    if (cr) outHeaders.set('Content-Range', cr);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha de conexão no Edge Stream';
    return new Response(JSON.stringify({ error: msg }), {
      status: 502,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }
}
