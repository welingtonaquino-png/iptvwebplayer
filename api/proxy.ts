import type { VercelRequest, VercelResponse } from '@vercel/node';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

function setCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type');
}

interface RawUpstream {
  status: number;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
  finalUrl: string;
}

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: false
});

function requestOnce(
  targetUrl: string,
  userAgent: string,
  rangeHeader?: string,
  redirectsLeft = 5,
  timeoutMs = 15000
): Promise<RawUpstream> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      reject(new Error(`URL inválida: ${targetUrl}`));
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;

    const reqHeaders: Record<string, string> = {
      'User-Agent': userAgent,
      'Accept': '*/*',
      'Connection': 'close'
    };
    if (rangeHeader) reqHeaders['Range'] = rangeHeader;

    const req = mod.request(
      parsed,
      {
        method: 'GET',
        headers: reqHeaders,
        timeout: timeoutMs,
        ...(isHttps ? { agent: insecureHttpsAgent } : {})
      },
      (resp) => {
        const status = resp.statusCode || 500;
        const loc = resp.headers.location;
        if (status >= 300 && status < 400 && loc && redirectsLeft > 0) {
          resp.resume();
          try {
            const nextUrl = new URL(loc, parsed).toString();
            requestOnce(nextUrl, userAgent, rangeHeader, redirectsLeft - 1, timeoutMs)
              .then(resolve)
              .catch(reject);
          } catch (e) {
            reject(e);
          }
          return;
        }
        resolve({ status, headers: resp.headers, stream: resp, finalUrl: targetUrl });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout após ${Math.round(timeoutMs / 1000)}s conectando a ${parsed.host}`));
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchWithSmartFallback(targetUrl: string, rangeHeader?: string): Promise<RawUpstream> {
  const userAgents = [
    'IPTVSmartersPro',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'VLC/3.0.18 LibVLC/3.0.18'
  ];

  const candidates = [targetUrl];
  if (targetUrl.toLowerCase().startsWith('http://')) {
    candidates.push('https://' + targetUrl.slice(7));
  } else if (targetUrl.toLowerCase().startsWith('https://')) {
    candidates.push('http://' + targetUrl.slice(8));
  }

  let lastErr: unknown = null;

  for (const url of candidates) {
    for (const ua of userAgents) {
      try {
        const result = await requestOnce(url, ua, rangeHeader, 5, 12000);
        // If blocked by 403/406/429 with this UA, try next UA
        if ((result.status === 403 || result.status === 406) && ua !== userAgents[userAgents.length - 1]) {
          result.stream.resume();
          continue;
        }
        return result;
      } catch (err) {
        lastErr = err;
        // Network/timeout error usually won't change by swapping UA, move to next protocol candidate
        break;
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Não foi possível conectar ao servidor IPTV');
}

function readStreamText(stream: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    stream.on('error', reject);
  });
}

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
    const { status, headers, stream, finalUrl } = await fetchWithSmartFallback(rawUrl, range);

    const contentTypeHeader = headers['content-type'];
    const contentType = Array.isArray(contentTypeHeader)
      ? contentTypeHeader[0]
      : contentTypeHeader || 'application/octet-stream';

    const isHlsPlaylist =
      shouldRewrite &&
      (contentType.toLowerCase().includes('mpegurl') || finalUrl.toLowerCase().includes('.m3u8'));

    res.status(status);
    res.setHeader('Cache-Control', 'no-store');

    if (isHlsPlaylist) {
      const text = await readStreamText(stream);
      const rewritten = rewriteM3u8(text, finalUrl);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.send(rewritten);
      return;
    }

    res.setHeader('Content-Type', contentType);
    const contentLength = headers['content-length'];
    const contentRange = headers['content-range'];
    if (contentLength) res.setHeader('Content-Length', String(contentLength));
    if (contentRange) res.setHeader('Content-Range', String(contentRange));

    stream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    stream.pipe(res);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha ao conectar ao servidor IPTV';
    const causeCode =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    const detail = causeCode ? `${msg} (${causeCode})` : msg;
    res.status(502).json({
      error: detail,
      hint: 'Se o provedor IPTV bloquear IPs de nuvem/datacenter (Vercel), a requisição via proxy pode dar timeout ou erro 502.'
    });
  }
}
