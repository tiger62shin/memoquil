const file = document.querySelector('#file');
const filename = document.querySelector('#filename');
const viewer = document.querySelector('#viewer');
const editorPane = document.querySelector('#editor');
const lock = document.querySelector('#lock');
const printButton = document.querySelector('#print');
const settings = document.querySelector('#settings');
const theme = document.querySelector('#theme');
const statusText = document.querySelector('#save-status');
const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
const notes = new Map();

let database;
let editor;
let draft;
let switching = false;
let saving = null;
let saveFailed = false;

mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true });

function renderMarkdown(markdown) {
  const content = DOMPurify.sanitize(marked.parse(markdown), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote',
      'strong', 'em', 'del', 's', 'ul', 'ol', 'li', 'a', 'img', 'pre', 'code',
      'table', 'thead', 'tbody', 'tr', 'th', 'td', 'input', 'sub', 'sup', 'kbd',
    ],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'align', 'start', 'class', 'type', 'checked', 'disabled'],
    ALLOW_DATA_ATTR: false,
  });
  // 本文の HTML にアプリ用のクラスや操作可能なフォームを持ち込まない。
  for (const element of content.querySelectorAll('[class]')) {
    if (element.matches('pre > code.language-mermaid')) element.className = 'language-mermaid';
    else element.removeAttribute('class');
  }
  for (const input of content.querySelectorAll('input')) {
    if (input.type === 'checkbox') input.disabled = true;
    else input.remove();
  }
  showImages(content);
  return content;
}

async function drawDiagrams(container) {
  for (const code of container.querySelectorAll('pre > code.language-mermaid')) {
    if (!code.isConnected) return;
    const source = code.textContent;
    try {
      const id = 'diagram-' + crypto.randomUUID();
      const { svg } = await mermaid.render(id, source);
      const diagram = document.createElement('div');
      diagram.className = 'mermaid-diagram';
      diagram.innerHTML = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true, html: true },
        ADD_TAGS: ['foreignObject'],
      });
      code.parentElement.replaceWith(diagram);
    } catch {
      // 不完全な図は Markdown のコードブロックとして読めるようにする。
      code.title = 'Check the Mermaid syntax.';
    }
  }
}

function updateCounts(text) {
  document.querySelector('#chars').textContent = Array.from(text).length;
  let words = 0;
  for (const part of segmenter.segment(text)) {
    if (part.isWordLike) words++;
  }
  document.querySelector('#words').textContent = words;
}

function updateFileList(selected) {
  file.length = 1;
  let unnamed = 0;
  for (const note of notes.values()) {
    const label = note.name || 'Untitled ' + ++unnamed;
    file.add(new Option(label, note.id));
  }
  file.value = notes.has(selected) ? selected : '';
}

function updateMode() {
  const editing = Boolean(draft);
  filename.hidden = editorPane.hidden = !editing;
  file.hidden = viewer.hidden = editing;
  lock.disabled = !editing && !file.value;
  const icon = lock.querySelector('img');
  icon.src = editing ? 'icons/lock_open.svg' : 'icons/lock.svg';
  icon.alt = lock.title = editing ? 'Unlock' : 'Lock';
  statusText.textContent = '';
}

function showNote() {
  clearImages();
  draft = null;
  updateMode();
  const note = notes.get(file.value);
  viewer.replaceChildren(note ? renderMarkdown(note.markdown) : '');
  viewer.scrollTop = 0;
  updateCounts(viewer.innerText.trim());
  drawDiagrams(viewer);
}

function setupEditorToolbar(instance) {
  // EasyMDE がモバイルで省略する表示切り替えも、同じ操作で使えるようにする。
  const buttons = instance.toolbarElements;
  for (const item of instance.toolbar) {
    if (!['side-by-side', 'fullscreen'].includes(item.name) || buttons[item.name]) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.title = item.title;
    button.setAttribute('aria-label', item.title);
    button.classList.add(item.name, 'no-disable');
    button.appendChild(document.createElement('i')).className = item.className;
    button.addEventListener('click', () => item.action(instance));
    (buttons['side-by-side'] || buttons.preview).after(button);
    buttons[item.name] = button;
  }
  for (const button of instance.toolbar_div.querySelectorAll('button')) {
    button.tabIndex = 0;
  }
}

function createEditor() {
  let lastPreview;
  let lastDraft;
  let lastMarkdown;
  let diagramTimer;
  const instance = new EasyMDE({
    element: document.querySelector('#markdown'),
    autoDownloadFontAwesome: false,
    spellChecker: false,
    nativeSpellcheck: false,
    lineNumbers: true,
    sideBySideFullscreen: false,
    status: ['lines', 'words', 'cursor'],
    minHeight: '0px',
    toolbar: [
      'bold', 'italic', 'heading', '|', 'quote', 'unordered-list', 'ordered-list',
      '|', 'link',
      {
        name: 'image',
        className: 'fa fa-image',
        title: 'Insert Image',
        action: chooseLocalImages,
      },
      '|', 'preview', 'side-by-side', 'fullscreen', '|',
      {
        name: 'guide',
        className: 'fa fa-question-circle',
        title: 'Markdown Guide',
        noDisable: true,
        action: () => alertUser({
          title: 'Markdown Guide',
          html: document.querySelector('#markdown-guide').innerHTML,
        }),
      },
    ],
    previewRender(markdown, preview) {
      // スクロールやカーソル移動だけではプレビューを描き直さない。
      if (lastDraft === draft && lastPreview === preview && lastMarkdown === markdown) return null;
      lastDraft = draft;
      lastPreview = preview;
      lastMarkdown = markdown;
      preview.replaceChildren(renderMarkdown(markdown));
      clearTimeout(diagramTimer);
      diagramTimer = setTimeout(() => drawDiagrams(preview), 250);
      return null;
    },
  });
  setupEditorToolbar(instance);
  instance.codemirror.getWrapperElement().addEventListener('paste', pasteImages, true);
  document.querySelector('footer').append(instance.gui.statusbar);
  instance.gui.sideBySide.setAttribute('aria-label', 'Markdown preview');
  instance.codemirror.getInputField().setAttribute('aria-label', 'Markdown editor');
  instance.codemirror.on('change', () => {
    updateCounts(instance.value());
    markChanged();
  });
  return instance;
}

function startEditing(note) {
  clearImages();
  if (!editor) editor = createEditor();
  draft = {
    id: note?.id || crypto.randomUUID(),
    isNew: !note,
    originalName: note?.name || '',
    dirty: false,
  };
  updateMode();
  filename.value = draft.originalName;
  validateFilename();
  editor.value(note?.markdown || '');
  if (!editor.isSideBySideActive()) editor.toggleSideBySide();
  editor.codemirror.clearHistory();
  editor.codemirror.refresh();
  editor.codemirror.scrollTo(0, 0);
  editor.gui.sideBySide.scrollTop = 0;
  draft.dirty = false;
  statusText.textContent = '';
  if (note?.name) editor.codemirror.focus();
  else filename.focus();
}

function markChanged() {
  if (!draft) return;
  draft.dirty = true;
  saveFailed = false;
  statusText.textContent = 'Unsaved';
}

function filenameError(name) {
  // 空欄は無題の下書きとして扱い、画面切り替え時に別途確認する。
  if (!name.trim()) return '';
  if (/[<>:"/\\|?*]/.test(name)) {
    return 'Remove these characters from the file name: < > : " / \\ | ? *';
  }
  if (/[\p{Cc}\p{Cs}]/u.test(name)) {
    return 'Remove control characters or invalid Unicode characters from the file name.';
  }
  if (name !== name.trim() || name.startsWith('.') || name.endsWith('.')) {
    return 'Do not start or end the file name with a space or a period.';
  }
  // Windows のデバイス名は拡張子を付けても使用できない。
  const stem = name.split('.', 1)[0].trimEnd();
  if (/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(stem)) {
    return 'This name is reserved by Windows. Choose a different file name.';
  }
  if (new TextEncoder().encode(name).length > 255) {
    return 'Use at most 255 UTF-8 bytes, including the file extension.';
  }
  return '';
}

function validateFilename() {
  const error = filenameError(filename.value.trim() ? filename.value : draft.originalName);
  filename.setCustomValidity(error);
  filename.setAttribute('aria-invalid', String(Boolean(error)));
  filename.title = error;
  return error;
}

async function confirmFilename() {
  const text = validateFilename();
  if (!text) return true;
  await alertUser({ icon: 'warning', title: 'Invalid file name', text, returnFocus: false });
  filename.focus();
  return false;
}

function alertUser(options) {
  return Swal.fire({ heightAuto: false, ...options });
}

function downloadFilename(name, format) {
  if (format === 'pdf') return name.replace(/\.(md|markdown|pdf)$/i, '') + '.pdf';
  return /\.(md|markdown)$/i.test(name) ? name : name + '.md';
}

function downloadNameError(name, format) {
  if (!name.trim()) return 'Enter a file name.';
  if (format === 'archive' || format === 'growi') return filenameError(name);
  return filenameError(name) || filenameError(downloadFilename(name, format));
}

function duplicateName(name) {
  return draft && Array.from(notes.values()).some((note) =>
    note.id !== draft.id && note.name === name
  );
}

async function askDownloadName(name, format) {
  const result = await alertUser({
    customClass: { popup: 'download-dialog' },
    title: 'File Title',
    html: 'Please give your file a title!<br>or just keep the default below.',
    input: 'text',
    inputValue: name.trim() ? name : 'my-memoquil-file',
    inputAttributes: { 'aria-label': 'File name', autocomplete: 'off', spellcheck: 'false' },
    inputAutoTrim: false,
    showCancelButton: true,
    reverseButtons: true,
    confirmButtonText: 'OK',
    cancelButtonText: 'Cancel',
    inputValidator(value) {
      const error = downloadNameError(value, format);
      if (error) return error;
      if (duplicateName(value)) {
        return 'A note with this name already exists. Enter a different file name.';
      }
    },
  });
  return result.isConfirmed ? result.value : null;
}

function downloadBlob(blob, name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

async function downloadArchive() {
  await ready;
  const current = draft;
  if (current?.imageImport && !(await current.imageImport)) return;
  if (current !== draft) return;

  let pending;
  const attachments = new Map();
  if (current) {
    const markdown = editor.value();
    let name = filename.value;
    if (downloadNameError(name, 'archive') || duplicateName(name)) {
      name = await askDownloadName(name, 'archive');
      if (name === null || current !== draft) return;
      filename.value = name;
      validateFilename();
      markChanged();
    }
    if (current.dirty || !notes.has(current.id)) {
      pending = { id: current.id, name, markdown, imagePaths: imagePaths(markdown) };
      for (const path of pending.imagePaths) {
        const blob = activeImages.get(path)?.blob;
        if (blob) attachments.set(path, blob);
      }
    }
  }

  try {
    const snapshot = readArchive(database);
    if (pending) autoSave();
    const archive = await snapshot;
    if (pending) {
      if (archive.notes.some((note) => note.id !== pending.id && note.name === pending.name)) {
        throw new Error('Duplicate name');
      }
      const saved = archive.notes.find((note) => note.id === pending.id);
      if (saved) Object.assign(saved, pending);
      else archive.notes.push({ ...pending, revision: 1 });
      for (const [path, blob] of attachments) archive.images.set(path, blob);
    }

    const createdAt = new Date().toISOString();
    const header = { format: 'memoquil', version: 1, databaseVersion: database.version, createdAt };
    // 画像ごとに変換し、全画像をまとめた巨大な文字列を作らない。
    const parts = ['{"metadata":', JSON.stringify(header), ',"notes":', JSON.stringify(archive.notes), ',"images":['];
    let first = true;
    for (const [path, blob] of archive.images) {
      if (!first) parts.push(',');
      parts.push(JSON.stringify({ path, data: await imageDataUrl(blob) }));
      first = false;
    }
    parts.push(']}');
    const stamp = createdAt.replace(/[:.]/g, '-');
    downloadBlob(new Blob(parts, { type: 'application/json' }), 'memoquil-' + stamp + '.json');
  } catch {
    await alertUser({
      icon: 'error',
      title: 'Could not create the archive',
      text: 'Check browser storage and note names, then try again.',
    });
  }
}

async function noteForExport(format) {
  const current = draft || notes.get(file.value);
  if (!current) {
    const action = format === 'growi' ? 'upload' : 'download';
    await alertUser({ icon: 'info', title: 'No note selected', text: 'Select or create a note to ' + action + '.' });
    return;
  }
  if (current.imageImport && !(await current.imageImport)) return;
  if (current !== (draft || notes.get(file.value))) return;

  // 自動保存の完了を待たずに、クリック時の Markdown 原文を使う。
  const markdown = draft ? editor.value() : current.markdown;
  let name = draft ? filename.value : current.name || '';
  if (downloadNameError(name, format)) {
    name = await askDownloadName(name, format);
    if (name === null || current !== (draft || notes.get(file.value))) return;
    if (draft && draft === current) {
      filename.value = name;
      validateFilename();
      markChanged();
      autoSave();
    }
  }

  return { name, markdown };
}

async function downloadNote(format) {
  const note = await noteForExport(format);
  if (!note) return;
  try {
    const { name, markdown } = note;
    const content = await embedNoteImages(markdown);
    const outputName = downloadFilename(name, format);
    const blob = format === 'pdf'
      ? await createNotePdf(content, outputName)
      : new Blob([content], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(blob, outputName);
  } catch {
    await alertUser({
      icon: 'error',
      title: 'Could not download the note',
      text: format === 'pdf'
        ? 'Check that the local PDF libraries, fonts and note images are available, then try again.'
        : 'Check that the images in this note are available and try again.',
    });
  }
}

async function showAbout() {
  const result = await alertUser({
    customClass: { popup: 'about-dialog' },
    imageUrl: 'memoquil.png',
    imageAlt: '',
    title: 'MEMOQUIL',
    text: 'Write in Markdown and see a preview as you type. Your notes are saved automatically in this browser. To continue writing, select a file and click the lock. Click the open lock to return to reading mode.',
    confirmButtonText: 'Start Writing',
    buttonsStyling: false,
    returnFocus: false,
    footer: document.querySelector('#about-links').innerHTML,
    didOpen(popup) {
      const guide = document.querySelector('#markdown-guide');
      popup.querySelector('.about-guide').append(guide.content.cloneNode(true));
    },
  });

  if (!result.isConfirmed) {
    document.querySelector('#info').focus();
  } else if (draft) {
    if (editor.isPreviewActive()) editor.toggleSideBySide();
    editor.codemirror.focus();
  } else {
    await switchMode(!file.value);
  }
}

function reportSaveError(error) {
  saveFailed = true;
  statusText.textContent = 'Save failed';
  let text = 'Your changes are still in the editor. Check browser storage settings and available space, then try again.';
  if (error.name === 'ConstraintError') {
    text = 'A note with this name already exists. Enter a different file name.';
  } else if (error.message === 'Conflict') {
    text = 'This note was updated in another tab. Copy your changes before reloading.';
  }
  return alertUser({ icon: 'error', title: 'Could not save the note', text });
}

async function saveDraft(discard = false) {
  const previous = notes.get(draft.id);
  if (discard && !previous) return;
  if (!discard && !draft.dirty) return;
  const input = filename.value;
  // 入力途中の不正な名前ではリネームせず、本文のみを自動保存する。
  const invalid = validateFilename();
  const name = invalid ? previous?.name : input.trim() || draft.originalName;
  if (invalid && name && filenameError(name)) return;
  const markdown = editor.value();
  const next = discard ? null : {
    id: draft.id,
    name: name || undefined,
    markdown,
    imagePaths: imagePaths(markdown),
    revision: (previous?.revision || 0) + 1,
  };
  statusText.textContent = 'Saving…';
  const attachments = [];
  for (const path of next?.imagePaths || []) {
    if (previous?.imagePaths?.includes(path)) continue;
    const blob = activeImages.get(path)?.blob;
    if (blob) attachments.push([path, blob]);
  }
  await writeNote(database, previous, next, attachments);
  if (next) notes.set(next.id, next);
  else notes.delete(previous.id);

  // 書き込み中に入力が進んだ場合は未保存のまま次回へ引き継ぐ。
  if (markdown === editor.value() && input === filename.value) {
    draft.dirty = false;
    statusText.textContent = invalid ? 'Text saved only' : name ? 'Saved' : 'Draft saved';
  }
}

function autoSave() {
  if (!draft?.dirty || switching || saving || saveFailed) return;
  saving = saveDraft().catch(async (error) => {
    await reportSaveError(error);
    return false;
  }).finally(() => {
    saving = null;
  });
}

async function finishEditing() {
  // 切り替えの間だけ入力を止め、進行中の自動保存より後に最終版を保存する。
  filename.readOnly = true;
  editorPane.inert = true;
  try {
    if (draft.imageImport && !(await draft.imageImport)) return false;
    if (saving && (await saving) === false) return false;
    if (!(await confirmFilename())) return false;
    const missingName = !filename.value.trim();
    const emptyNewNote = draft.isNew && !editor.value().trim();
    if (missingName && !emptyNewNote) {
      const result = await alertUser({
        icon: 'question',
        title: 'No file name',
        text: draft.originalName
          ? 'Save changes under the original file name “' + draft.originalName + '”?'
          : 'Discard this draft?',
        showCancelButton: true,
        confirmButtonText: 'YES',
        cancelButtonText: 'NO',
        focusCancel: true,
      });
      if (!result.isConfirmed) return false;
    }
    const discard = missingName && !draft.originalName;
    await saveDraft(discard);
    updateFileList(discard ? file.value : draft.id);
    return true;
  } catch (error) {
    await reportSaveError(error);
    return false;
  } finally {
    filename.readOnly = false;
    editorPane.inert = false;
  }
}

async function deleteCurrentNote() {
  if (switching) return;
  switching = true;
  try {
    await ready;
    const current = draft || notes.get(file.value);
    if (!current) {
      await alertUser({ icon: 'info', title: 'No note selected', text: 'Select a note to delete.' });
      return;
    }
    // 保存途中の新規メモも、書き込みが完了した時点の ID と版で削除する。
    if (current.imageImport && !(await current.imageImport)) return;
    if (saving) await saving;
    const name = draft ? filename.value.trim() || draft.originalName : current.name;
    const result = await alertUser({
      icon: 'warning',
      title: 'Delete note?',
      text: name ? 'Delete “' + name + '”? This cannot be undone.' : 'Delete this untitled note? This cannot be undone.',
      showCancelButton: true,
      confirmButtonText: 'Yes',
      cancelButtonText: 'No',
      focusCancel: true,
      reverseButtons: true,
    });
    if (!result.isConfirmed) return;

    filename.readOnly = true;
    editorPane.inert = true;
    file.disabled = true;
    try {
      await writeNote(database, notes.get(current.id), null);
    } catch (error) {
      await alertUser({
        icon: 'error',
        title: 'Could not delete the note',
        text: error.message === 'Conflict'
          ? 'This note changed in another tab. Copy any unsaved changes before reloading.'
          : 'Check browser storage and try again.',
      });
      return;
    }
    notes.delete(current.id);
    saveFailed = false;
    updateFileList();
    if (draft?.isNew) startEditing();
    else showNote();
  } finally {
    file.disabled = false;
    filename.readOnly = false;
    editorPane.inert = false;
    switching = false;
  }
}

async function switchMode(newFile) {
  if (switching) return;
  switching = true;
  try {
    await ready;
    if (draft && !(await finishEditing())) {
      filename.focus();
      return;
    }
    if (newFile) startEditing();
    else if (draft) showNote();
    else if (file.value) startEditing(notes.get(file.value));
  } finally {
    switching = false;
  }
}

function applySettings() {
  const controls = settings.elements;
  const style = document.body.style;
  style.setProperty('--font-size', controls['font-size'].value + 'px');
  style.setProperty('--line-height', controls['line-height'].value);
  style.setProperty('--margin', controls.margin.value + '%');
  if (draft) editor.codemirror.refresh();
}

function setDarkMode(enabled) {
  document.body.classList.toggle('dark', enabled);
  theme.setAttribute('aria-pressed', String(enabled));
}

async function initialize() {
  const samples = Array.from(document.querySelectorAll('script[type="text/markdown"]'), (sample) => ({
    id: sample.id,
    name: sample.id + '.md',
    markdown: sample.textContent.trim(),
    revision: 1,
  }));
  try {
    database = await openDatabase(samples);
    for (const note of await readNotes(database)) notes.set(note.id, note);
    updateFileList();
  } catch {
    await alertUser({
      icon: 'error',
      title: 'Could not load notes',
      text: 'Check that IndexedDB is available in this browser.',
    });
  }
}

file.addEventListener('change', showNote);
document.querySelector('#info').addEventListener('click', showAbout);
filename.addEventListener('input', () => {
  validateFilename();
  markChanged();
});
filename.addEventListener('keydown', async (event) => {
  if (event.key === 'Enter' && !event.isComposing && await confirmFilename()) {
    editor.codemirror.focus();
  }
});
document.querySelector('#new-file').addEventListener('click', () => switchMode(true));
lock.addEventListener('click', () => switchMode(false));
document.querySelector('#download').addEventListener('click', () => downloadNote('markdown'));
printButton.addEventListener('click', () => downloadNote('pdf'));
document.querySelector('#growi').addEventListener('click', uploadToGrowi);
document.querySelector('#growi-settings').addEventListener('click', () => {
  settings.hidePopover();
  configureGrowi();
});
document.querySelector('#archive').addEventListener('click', downloadArchive);
document.querySelector('#restore').addEventListener('click', chooseRestoreFile);
document.querySelector('#delete').addEventListener('click', deleteCurrentNote);
settings.addEventListener('input', applySettings);
theme.addEventListener('click', () => {
  setDarkMode(!document.body.classList.contains('dark'));
});
settings.addEventListener('reset', () => {
  setDarkMode(false);
  requestAnimationFrame(applySettings);
});

const ready = initialize();
applySettings();
setInterval(autoSave, 3000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoSave();
});
window.addEventListener('beforeunload', (event) => {
  if (draft?.dirty) {
    event.preventDefault();
    event.returnValue = true;
  }
});
