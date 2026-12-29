# Welington IPTV Web

Versão web rápida e otimizada do **Welington IPTV Player** em **React + TypeScript + Vite + Tailwind CSS**, preparada para deploy gratuito na **Vercel (Hobby)** com proxy serverless em `/api/proxy`.

## Recursos incluídos na v1.0.0
- Login **Xtream Codes** e **Lista M3U** (com múltiplas contas salvas no navegador).
- Cache local em **IndexedDB** para abrir instantaneamente sem baixar a lista toda vez.
- Player com **HLS (`hls.js`)**, **MPEG-TS (`mpegts.js`)**, **MP4 nativo**, **Picture-in-Picture** e **Tela Cheia**.
- Modo **Direto** (economiza banda da Vercel) + botão **Proxy ON** (resolve bloqueios CORS/HTTP em 1 clique).
- **TV ao Vivo** com EPG (Agora / A seguir), **Filmes**, **Séries** (com seletor de temporadas/episódios) e **Favoritos**.
- Busca instantânea sem acento e 3 temas (**Sky**, **AMOLED**, **Cinema**).
- Pronto como **PWA** (instalável no celular e no PC).

## Como publicar na Vercel (Hobby)
1. Crie um novo repositório no GitHub (ex.: `welington-iptv-web`).
2. Extraia este ZIP na pasta do repositório e faça `git push`.
3. Acesse [vercel.com](https://vercel.com), clique em **Add New → Project** e importe o repositório.
4. Deixe o framework como **Vite** (detectado automaticamente) e clique em **Deploy**.
