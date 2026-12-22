const field = document.querySelector('input');
const connect = document.querySelector('#pair');
const message = document.querySelector('[role=status]');

async function checkTab(tab, site) {
  const reply = await chrome.tabs.sendMessage(tab.id, { type: 'memoquil-check' }, { frameId: 0 }).catch(() => null);
  message.textContent = reply?.site === site
    ? 'Connected. Use the GROWI button in memoquil.'
    : 'No connection to this tab. Save your note, reload memoquil and reopen this popup.';
}

async function setup() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { source, site } = await chrome.storage.local.get(['source', 'site']);
  field.value = site || '';
  if (!await chrome.extension.isAllowedFileSchemeAccess()) {
    message.textContent = 'Enable “Allow access to file URLs” in the extension details, then reload memoquil.';
    return;
  }
  const fileUrl = tab.url?.split('#')[0];
  if (!fileUrl?.startsWith('file:///') || !fileUrl.endsWith('/index.html') || tab.title !== 'memoquil') {
    message.textContent = 'Open the local memoquil index.html first.';
    return;
  }
  document.querySelector('#source').textContent = fileUrl;
  if (site && source?.split('#')[0] === fileUrl) await checkTab(tab, site);
  connect.disabled = false;
  connect.onclick = async () => {
    try {
      const target = new URL(field.value.trim());
      if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash) {
        throw new Error();
      }
      const origin = 'https://' + target.hostname + '/*';
      if (!await chrome.permissions.request({ origins: [origin] })) {
        message.textContent = 'Site access was not granted.';
        return;
      }
      const address = target.href.replace(/\/+$/, '');
      await chrome.storage.local.set({ source: fileUrl, site: address });
      await checkTab(tab, address);
    } catch {
      message.textContent = 'Check the HTTPS URL and extension site permissions.';
    }
  };
}

document.querySelector('#clear').onclick = async () => {
  await chrome.storage.local.clear();
  const { origins } = await chrome.permissions.getAll();
  const sites = origins.filter((value) => value.startsWith('https://'));
  if (sites.length) await chrome.permissions.remove({ origins: sites });
  field.value = '';
  message.textContent = 'Disconnected.';
};

setup();
