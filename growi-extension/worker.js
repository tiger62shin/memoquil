// リクエストの URL は保存した接続先と許可した API から組み立てる。
async function sendGrowiRequest(request, sender) {
  const { source, site } = await chrome.storage.local.get(['source', 'site']);
  if (!source || sender.url?.split('#')[0] !== source.split('#')[0] ||
      sender.frameId !== 0 || !site || site !== request.site) {
    return { error: 'pairing' };
  }
  const { endpoint, method, key, data } = request;
  const queryAuth = request.queryAuth === true && method !== 'GET';
  const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' };
  let body;
  if (method === 'GET' && /^page(?:\/exist)?\?path=%2Fmemoquil%2F[^&#]+$/.test(endpoint)) {
    body = undefined;
  } else if (endpoint === 'page' && (method === 'POST' || method === 'PUT')) {
    headers['Content-Type'] = 'application/json';
    const page = method === 'POST'
      ? { path: data.path, body: data.body }
      : { pageId: data.pageId, revisionId: data.revisionId, body: data.body };
    body = JSON.stringify(queryAuth ? page : { ...page, access_token: key });
  } else if (method === 'POST' && endpoint === 'attachment') {
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    body = new FormData();
    if (!queryAuth) body.append('access_token', key);
    body.append('page_id', data.pageId);
    body.append('file', new Blob([bytes], { type: data.type }), data.filename);
  } else {
    return { error: 'invalid' };
  }

  const url = new URL(site + '/_api/v3/' + endpoint);
  if (queryAuth) {
    // 送信元検査で拒否され、ユーザーが明示的に許可した再試行のみ。
    if (url.protocol !== 'https:') return { error: 'invalid' };
    delete headers.Authorization;
    url.searchParams.set('access_token', key);
  }
  const response = await fetch(url.href, {
    method, headers, body, credentials: 'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    const details = await response.text().catch(() => '');
    return { status: response.status, details, version: chrome.runtime.getManifest().version };
  }
  try {
    return { data: await response.json() };
  } catch {
    return { error: 'format' };
  }
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  sendGrowiRequest(request, sender).then(respond, () => respond({ error: 'connection' }));
  return true;
});
