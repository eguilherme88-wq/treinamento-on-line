"use strict";

// Versão do proxy de vídeo do Drive. A página só usa o streaming se este SW responder ao "ping".
const DRIVE_PROXY_VERSION = 1;
const DRIVE_PREFIX = new URL("./__drive-video/", self.registration.scope).href;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", event => {
  if (event.data?.type === "drive-proxy-ping") {
    event.ports[0]?.postMessage({ type: "drive-proxy-pong", version: DRIVE_PROXY_VERSION });
  }
});

// Repassa o pedido do <video> para a API do Drive com o token no cabeçalho,
// incluindo o cabeçalho Range, para o vídeo tocar enquanto baixa (e permitir avançar).
async function proxyDriveVideo(request) {
  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice(new URL(DRIVE_PREFIX).pathname.length));
  const token = url.searchParams.get("t") || "";
  const resourceKey = url.searchParams.get("rk") || "";
  if (!/^[\w-]+$/.test(id) || !token) return new Response("", { status: 400 });

  const headers = { Authorization: `Bearer ${token}` };
  const range = request.headers.get("Range");
  if (range) headers.Range = range;
  if (resourceKey) headers["X-Goog-Drive-Resource-Keys"] = `${id}/${resourceKey}`;

  const upstream = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
    { headers, signal: request.signal }
  );
  const out = new Headers();
  for (const name of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  if (!out.has("Accept-Ranges")) out.set("Accept-Ranges", "bytes");
  out.set("Cache-Control", "no-store");
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}

self.addEventListener("fetch", event => {
  const url = event.request.url;
  if (url.startsWith(DRIVE_PREFIX)) {
    event.respondWith(proxyDriveVideo(event.request).catch(() => new Response("", { status: 502 })));
    return;
  }
  if (event.request.mode !== "navigate" ||
      !url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Partner Treinamentos</title><h1>Sem conexão</h1><p>Conecte-se à internet e recarregue para acessar os treinamentos.</p></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  )));
});
