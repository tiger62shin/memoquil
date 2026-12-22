// アーカイブの内容をすべて検証してから IndexedDB の書き込みを開始する。
async function parseArchive(source) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer());
  const { metadata, notes, images } = JSON.parse(text);
  if (metadata?.format !== 'memoquil' || metadata.version !== 1 ||
      metadata.databaseVersion !== database.version || !Number.isFinite(Date.parse(metadata.createdAt)) ||
      !Array.isArray(notes) || !Array.isArray(images)) {
    throw new Error('Unsupported archive');
  }

  const ids = new Set();
  const names = new Set();
  for (const note of notes) {
    const { id, name, markdown, revision } = note;
    if (typeof id !== 'string' || !id.trim() || ids.has(id) ||
        typeof markdown !== 'string' || !Number.isSafeInteger(revision) || revision < 1) {
      throw new Error('Invalid note');
    }
    ids.add(id);
    // 無題で自動保存された下書きには name がない。
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim() || filenameError(name) || names.has(name)) {
        throw new Error('Invalid note name');
      }
      names.add(name);
    }
    const paths = imagePaths(markdown);
    if (note.imagePaths !== undefined && (!Array.isArray(note.imagePaths) ||
        note.imagePaths.length !== paths.length || paths.some((path, i) => note.imagePaths[i] !== path))) {
      throw new Error('Invalid image references');
    }
    if (paths.length) note.imagePaths = paths;
  }

  const blobs = new Map();
  for (const { path, data } of images) {
    if (typeof path !== 'string' || imagePaths(path)[0] !== path || blobs.has(path) ||
        typeof data !== 'string') {
      throw new Error('Invalid image entry');
    }
    const header = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(data);
    if (!header) throw new Error('Invalid image type');
    const binary = atob(data.slice(header[0].length));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: header[1] });
    await checkImageBlob(blob);
    blobs.set(path, blob);
  }
  for (const note of notes) {
    if (note.imagePaths?.some((path) => !blobs.has(path))) throw new Error('Missing image');
  }
  return { notes, images: blobs };
}

async function chooseRestoreFile() {
  if (switching) return;
  const current = draft;
  if (current) {
    const result = await alertUser({
      icon: 'warning',
      title: 'Restore archive?',
      text: 'You are editing a note. Restoring will discard your current edits and replace all notes and images.',
      showCancelButton: true,
      confirmButtonText: 'Yes',
      cancelButtonText: 'No',
      focusCancel: true,
      reverseButtons: true,
    });
    if (!result.isConfirmed || current !== draft) return;
  }
  const picker = document.querySelector('#restore-file');
  picker.value = '';
  picker.onchange = () => {
    const source = picker.files[0];
    picker.value = '';
    if (source && current === draft && !switching) restoreArchive(source);
  };
  picker.click();
}

async function restoreArchive(source) {
  switching = true;
  filename.readOnly = true;
  editorPane.inert = true;
  let archive;
  try {
    await ready;
    if (draft?.imageImport && !(await draft.imageImport)) return;
    if (saving && (await saving) === false) return;
    archive = await parseArchive(source);
    await replaceArchive(database, archive);
  } catch {
    await alertUser({
      icon: 'error',
      title: 'Could not restore the archive',
      text: archive
        ? 'Check the available browser storage. Your existing notes and images were kept.'
        : 'Select a valid memoquil archive with all of its images. Your existing data was kept.',
    });
    return;
  } finally {
    switching = false;
    filename.readOnly = false;
    editorPane.inert = false;
  }

  notes.clear();
  for (const note of archive.notes) notes.set(note.id, note);
  saveFailed = false;
  updateFileList();
  showNote();
  statusText.textContent = 'Restored';
}
