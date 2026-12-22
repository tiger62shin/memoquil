// Markdown には永続的な参照だけを残し、表示用の URL はメモごとに管理する。
const imagePath = /memoquil-images\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g;
const activeImages = new Map();

function imagePaths(markdown) {
  return [...new Set(markdown.match(imagePath))];
}

function imageDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// 外部画像を取得せず、Markdown の画像として使われているローカル画像だけを集める。
async function collectNoteImages(markdown) {
  const paths = new Set(imagePaths(markdown));
  const images = new Map();
  if (!paths.size) return images;
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (token.type !== 'image' || !paths.has(token.href)) return;
    if (!images.has(token.href)) {
      const cached = activeImages.get(token.href);
      images.set(token.href, cached?.blob || cached?.loading || readImage(database, token.href));
    }
  });
  await Promise.all(Array.from(images, async ([path, value]) => {
    const blob = await value;
    if (!(blob instanceof Blob)) throw new Error('Image unavailable');
    images.set(path, blob);
  }));
  return images;
}

async function embedNoteImages(markdown) {
  const images = await collectNoteImages(markdown);
  for (const [path, blob] of images) {
    const url = await imageDataUrl(blob);
    markdown = markdown.replaceAll('](' + path + ')', '](' + url + ')');
  }
  return markdown;
}

function clearImages() {
  for (const image of activeImages.values()) {
    if (image.url) URL.revokeObjectURL(image.url);
  }
  activeImages.clear();
}

function chooseLocalImages() {
  if (!draft || switching || draft.imageImport || editor.isPreviewActive()) return;
  const target = draft;
  const picker = document.querySelector('#image-files');
  picker.value = '';
  picker.onchange = () => {
    if (draft !== target || switching || !picker.files.length) return;
    const files = Array.from(picker.files);
    picker.value = '';
    target.imageImport = importLocalImages(files).finally(() => {
      target.imageImport = null;
    });
  };
  picker.click();
}

async function checkImageBlob(blob) {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

async function importLocalImages(files) {
  const images = [];
  for (const file of files) {
    try {
      if (!file.type.startsWith('image/')) throw new Error('Not an image');
      // 元ファイルの変更や移動に影響されないよう、内容をコピーして検証する。
      const blob = new Blob([await file.arrayBuffer()], { type: file.type });
      await checkImageBlob(blob);
      images.push(blob);
    } catch {
      await alertUser({
        icon: 'error',
        title: 'Could not insert images',
        text: 'Cannot read “' + file.name + '” as an image. No images were inserted.',
      });
      return false;
    }
  }
  insertImages(images);
  editor.codemirror.focus();
  return true;
}

function pasteImages(event) {
  if (!draft || switching || editor.isPreviewActive() || !event.clipboardData) return;
  const files = Array.from(event.clipboardData.files).filter((file) =>
    file.type.startsWith('image/')
  );
  if (!files.length) {
    for (const item of event.clipboardData.items) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (!files.length) return;

  event.preventDefault();
  event.stopPropagation();
  insertImages(files.map((file) => file.slice(0, file.size, file.type)));
}

function insertImages(images) {
  const references = images.map((blob) => {
    const path = 'memoquil-images/' + crypto.randomUUID();
    activeImages.set(path, { blob });
    return '![Image](' + path + ')';
  });
  editor.codemirror.replaceSelection(references.join('\n'), 'end', 'paste');
  autoSave();
}

async function showImage(element, path) {
  let image = activeImages.get(path);
  try {
    if (!image) {
      image = { loading: readImage(database, path) };
      activeImages.set(path, image);
    }
    if (!image.blob) image.blob = await image.loading;
    // 読み込み中にメモを切り替えた場合は古い画像を表示しない。
    if (activeImages.get(path) !== image) return;
    if (!(image.blob instanceof Blob)) {
      element.alt = 'Image unavailable';
      return;
    }
    image.url ??= URL.createObjectURL(image.blob);
    element.src = image.url;
  } catch {
    if (activeImages.get(path) === image) activeImages.delete(path);
    element.alt = 'Image unavailable';
  }
}

function showImages(content) {
  for (const element of content.querySelectorAll('img[src^="memoquil-images/"]')) {
    const path = element.getAttribute('src');
    // 参照の編集中もローカルのパスをブラウザに取得させない。
    element.removeAttribute('src');
    if (imagePaths(path)[0] === path) showImage(element, path);
  }
}
