const growiUrlKey = 'memoquil.growi.url';
const growiSessionKey = 'memoquil.growi.session';
let growiUrl = '';
let growiConnection;
let growiUploading = false;

// 接続先をキーに結び付け、別サイトには使い回さない。
try {
  growiUrl = localStorage.getItem(growiUrlKey) || '';
  const saved = JSON.parse(sessionStorage.getItem(growiSessionKey));
  if (saved?.url === growiUrl && growiUrl && typeof saved.key === 'string' && saved.key) {
    growiConnection = { url: growiUrl, key: saved.key };
  }
} catch {
  // ブラウザでストレージが制限されていても、入力した設定はメモリで使える。
}

function clearGrowiKey() {
  growiConnection = undefined;
  try {
    sessionStorage.removeItem(growiSessionKey);
  } catch {
    // ストレージを利用できない場合はメモリのみ消去する。
  }
}

function saveGrowiConnection(connection) {
  clearGrowiKey();
  growiUrl = connection.url;
  growiConnection = connection;
  try {
    localStorage.setItem(growiUrlKey, growiUrl);
    sessionStorage.setItem(growiSessionKey, JSON.stringify(connection));
  } catch {
    console.warn('[memoquil] GROWI settings could not be saved. They will need to be entered again after reload.');
  }
}

window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage || (event.key !== null && event.key !== growiUrlKey)) return;
  growiUrl = event.newValue || '';
  if (growiConnection?.url !== growiUrl) clearGrowiKey();
});

async function configureGrowi(path) {
  const fields = document.querySelector('#growi-fields').content.firstElementChild.cloneNode(true);
  const urlInput = fields.querySelector('[type=url]');
  const keyInput = fields.querySelector('[type=password]');
  urlInput.value = growiUrl;
  const saved = growiConnection;
  if (saved) {
    keyInput.placeholder = 'Saved in this tab';
    urlInput.addEventListener('input', () => {
      keyInput.placeholder = urlInput.value === saved.url ? 'Saved in this tab' : 'Access token';
    });
  }
  fields.querySelector('p').textContent = path ? 'Upload to ' + path : 'Page folder: /memoquil/';
  const result = await alertUser({
    title: 'GROWI settings',
    html: fields,
    showCancelButton: true,
    reverseButtons: true,
    showDenyButton: !path && Boolean(growiConnection),
    denyButtonText: 'Forget API key',
    confirmButtonText: path ? 'Upload' : 'OK',
    didOpen: () => (urlInput.value ? keyInput : urlInput).focus(),
    preConfirm() {
      let url;
      try {
        url = new URL(urlInput.value.trim());
      } catch {
        return Swal.showValidationMessage('Enter the GROWI site URL.');
      }
      const local = ['localhost', '127.0.0.1'].includes(url.hostname);
      if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
          url.username || url.password || url.search || url.hash) {
        return Swal.showValidationMessage('Use an HTTPS site URL without credentials, a query or a fragment.');
      }
      const address = url.href.replace(/\/+$/, '');
      const key = keyInput.value.trim() || (saved && saved === growiConnection && saved.url === address ? saved.key : '');
      if (!key || /\s/.test(key)) return Swal.showValidationMessage('Enter the access token without the Bearer prefix.');
      return { url: address, key };
    },
  });
  keyInput.value = '';
  if (result.isDenied) clearGrowiKey();
  if (!result.isConfirmed) return;
  saveGrowiConnection(result.value);
  return growiConnection;
}

async function requestGrowiDirectly(connection, endpoint, method, data) {
  const headers = { Authorization: 'Bearer ' + connection.key, Accept: 'application/json' };
  let body = data;
  // GROWI の送信元検査用に、書き込み時だけ本文にもトークンを渡す。
  if (data instanceof FormData) {
    data.set('access_token', connection.key);
  } else if (data) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ ...data, access_token: connection.key });
  }
  let response;
  try {
    response = await fetch(connection.url + '/_api/v3/' + endpoint, {
      method, headers, body, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      cache: 'no-store', signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error('direct');
  }
  if (!response.ok) {
    const error = new Error('GROWI request failed');
    error.status = response.status;
    error.details = await response.text().catch(() => '');
    throw error;
  }
  return response.json().catch(() => { throw new Error('format'); });
}

// リクエストやレスポンス全体は出力せず、エラーの説明だけを取り出す。
function growiErrorDetails(text, key, body) {
  if (!text) return [];
  let entries;
  try {
    const json = JSON.parse(text);
    entries = json?.errors ?? json?.error ?? json;
  } catch {
    if (/^\s*</.test(text)) return ['HTML response'];
    entries = text;
  }
  const messages = [];
  for (const entry of [entries].flat().slice(0, 10)) {
    const fields = typeof entry === 'string' ? [entry] : [entry?.code, entry?.message, entry?.msg];
    let message = fields.filter((field) => field && ['string', 'number'].includes(typeof field)).join(' ');
    if (!message) continue;
    for (const secret of [encodeURIComponent(key), key, body]) {
      if (secret) message = message.replaceAll(secret, '[redacted]');
    }
    messages.push(message.slice(0, 1000));
  }
  return messages;
}

async function growiRequest(connection, endpoint, method = 'GET', data) {
  try {
    return await requestGrowiDirectly(connection, endpoint, method, data);
  } catch (error) {
    error.diagnostic = {
      transport: 'direct',
      api: method + ' /_api/v3/' + endpoint.split('?')[0],
      status: error.status,
      details: growiErrorDetails(error.details, connection.key, data?.body),
    };
    throw error;
  }
}

async function uploadToGrowi() {
  if (growiUploading) return;
  growiUploading = true;
  let partial = false;
  try {
    const note = await noteForExport('growi');
    if (!note) return;
    const path = '/memoquil/' + note.name;
    const connection = growiConnection || await configureGrowi(path);
    if (!connection) return;
    const images = await collectNoteImages(note.markdown).catch(() => { throw new Error('images'); });
    const query = '?path=' + encodeURIComponent(path);
    const { isExist } = await growiRequest(connection, 'page/exist' + query);
    if (typeof isExist !== 'boolean') throw new Error('Invalid response');

    let body = note.markdown;
    let result;
    if (isExist) {
      result = await growiRequest(connection, 'page' + query);
      if (result.page?.path !== path) throw new Error('Page mismatch');
      const answer = await alertUser({
        icon: 'warning',
        title: 'Update GROWI page?',
        text: 'Replace the contents of ' + connection.url + path + '?',
        showCancelButton: true,
        reverseButtons: true,
        focusCancel: true,
        confirmButtonText: 'Update',
      });
      if (!answer.isConfirmed) return;
    } else {
      // 新規ページの添付先には作成後のページ ID が必要。
      result = await growiRequest(connection, 'page', 'POST', { path, body });
      partial = true;
    }
    const page = result.page;
    const pageId = page?._id || page?.id;
    if (!pageId) throw new Error('Missing page ID');
    if (isExist || images.size) {
      const revision = result.revision || page.revision;
      const revisionId = typeof revision === 'string' ? revision : revision?._id || revision?.id;
      if (!revisionId) throw new Error('Missing revision ID');
      for (const [local, blob] of images) {
        const form = new FormData();
        form.append('page_id', pageId);
        const extension = blob.type.split('/')[1].split('+')[0];
        form.append('file', blob, local.split('/')[1] + '.' + extension);
        const { attachment } = await growiRequest(connection, 'attachment', 'POST', form);
        partial = true;
        const remote = attachment?.filePathProxied;
        if (!/^\/attachment\/[a-z0-9_-]+$/i.test(remote)) throw new Error('Invalid attachment path');
        body = body.replaceAll('](' + local + ')', '](' + remote + ')');
      }
      const updated = await growiRequest(connection, 'page', 'PUT', { pageId, revisionId, body });
      if (!updated.page) throw new Error('Invalid update response');
    }
    await alertUser({ icon: 'success', title: 'Uploaded to GROWI', text: connection.url + path });
  } catch (error) {
    const info = error.diagnostic;
    const reason = info?.details.length ? info.details.join('\n') : error.message;
    const status = info?.status ? 'HTTP ' + info.status : '';
    console.log('[memoquil] GROWI upload failed', info?.transport || 'local', info?.api || '', status, reason);
    let text = 'Unexpected GROWI API response. Check the site URL and API version.';
    if (error.message === 'images') text = 'A local image could not be read. Check the images in this note.';
    if (error.message === 'direct') {
      text = location.protocol === 'file:'
        ? 'Check the GROWI URL and network. The server must allow CORS from local files.'
        : 'Check the GROWI site URL, network and CORS permissions for ' + location.origin + '.';
    }
    if (error.status === 401 || error.status === 403) text = 'Check the API key and page permissions in GROWI settings.';
    else if (error.status === 409) text = 'The page has changed. Check the latest version in GROWI before trying again.';
    else if (error.status) text = 'GROWI returned HTTP ' + error.status + '. Check the site URL and page settings.';
    if (partial) text += ' The page or some attachments may already exist in GROWI.';
    await alertUser({ icon: 'error', title: 'Could not upload to GROWI', text });
  } finally {
    growiUploading = false;
  }
}
