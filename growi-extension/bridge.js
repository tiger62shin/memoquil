// ペアリングしたファイルのトップフレームでのみ有効にする。
let pairedSite;

async function refreshConnection() {
  const { source, site } = await chrome.storage.local.get(['source', 'site']);
  const state = document.documentElement.dataset;
  state.growiVersion = chrome.runtime.getManifest().version;
  pairedSite = source?.split('#')[0] === location.href.split('#')[0] ? site : undefined;
  if (pairedSite) state.growiSite = pairedSite;
  else delete state.growiSite;
  return pairedSite;
}

chrome.storage.onChanged.addListener(refreshConnection);
refreshConnection();

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (request.type !== 'memoquil-check') return;
  refreshConnection().then((site) => respond({ site }), () => respond({}));
  return true;
});

// 拡張機能を更新した後は、古いタブに残った接続表示を信用しない。
document.addEventListener('memoquil-growi-check', () => {
  if (!chrome.runtime?.id) return;
  document.dispatchEvent(new CustomEvent('memoquil-growi-ready', { detail: pairedSite || '' }));
});

document.addEventListener('memoquil-growi', async (event) => {
  if (!pairedSite || !chrome.runtime?.id) return;
  const message = JSON.parse(event.detail);
  let response;
  try {
    response = await chrome.runtime.sendMessage(message);
  } catch {
    response = { error: 'connection' };
  }
  document.dispatchEvent(new CustomEvent('memoquil-growi-' + message.id, {
    detail: JSON.stringify(response),
  }));
});
