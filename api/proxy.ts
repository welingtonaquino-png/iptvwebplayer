import type { VercelRequest, VercelResponse } from '@vercel/node';

function setCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type');
}

async function fetchWithFallback(targetUrl: string, rangeHeader?: string): Promise<{ response: Response; finalUrl: string }> {
  const headers: Record<string, string> = {
    'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
    'Accept': '*/*'
  };
  if (rangeHeader) {
    headers['Range'] = rangeHeader;
  }

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      headers,
      redirect: 'follow'
    });
    return { response, finalUrl: response.url || targetUrl };
  } catch (err) {
    // Fallback automatic https:// -> http:// when IPTV server does not speak TLS on that port
    if (targetUrl.toLowerCase().startsWith('https://')) {
      const httpUrl = 'http://' + targetUrl.slice(8);
      const response = await fetch(httpUrl, {
        method: 'GET',
        headers,
        redirect: 'follow'
      });
      return { response, finalUrl: response.url || httpUrl };
    }
    throw err;
  }
}

function rewriteM3u8(body: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." inside EXT-X-KEY or EXT-X-MAP
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
          try {
            const abs = new URL(uri, base).toString();
            return `URI="/api/proxy?rewrite=1&url=${encodeURIComponent(abs)}"`;
          } catch {
            return `URI="${uri}"`;
          }
        });
      }
      try {
        const abs = new URL(trimmed, base).toString();
        const isPlaylist = abs.toLowerCase().includes('.m3u8');
        return `/api/proxy?${isPlaylist ? 'rewrite=1&' : ''}url=${encodeURIComponent(abs)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const rawUrl = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
  const shouldRewrite = req.query.rewrite === '1';

  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
    res.status(400).json({ error: 'Parâmetro url inválido.' });
    return;
  }

  try {
    const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const { response, finalUrl } = await fetchWithFallback(rawUrl, range);

    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const isHlsPlaylist =
      shouldRewrite &&
      (contentType.toLowerCase().includes('mpegurl') || finalUrl.toLowerCase().includes('.m3u8'));

    res.status(response.status);
    res.setHeader('Cache-Control', 'no-store');

    if (isHlsPlaylist) {
      const text = await response.text();
      const rewritten = rewriteM3u8(text, finalUrl);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.send(rewritten);
      return;
    }

    res.setHeader('Content-Type', contentType);
    const contentLength = response.headers.get('content-length');
    const contentRange = response.headers.get('content-range');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!response.body) {
      res.end();
      return;
    }

    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao conectar ao servidor IPTV';
    res.status(502).json({ error: message });
  }
}
