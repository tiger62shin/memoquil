// 名前を変更しても同じメモに書き込めるように、ID とファイル名を分ける。
function openDatabase(samples) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('memoquilDB', 2);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) {
        const store = request.result.createObjectStore('notes', { keyPath: 'id' });
        // 無題の下書きには name を設定しない。
        store.createIndex('name', 'name', { unique: true });
        for (const sample of samples) store.add(sample);
      }
      if (event.oldVersion < 2) {
        request.result.createObjectStore('images');
        const notes = request.transaction.objectStore('notes');
        notes.createIndex('imagePaths', 'imagePaths', { multiEntry: true });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database blocked'));
  });
}

function readImage(database, path) {
  return new Promise((resolve, reject) => {
    const request = database.transaction('images').objectStore('images').get(path);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readNotes(database) {
  return new Promise((resolve, reject) => {
    const request = database.transaction('notes').objectStore('notes').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 自動保存が途中に入らないように、メモと画像を同じトランザクションで読む。
function readArchive(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['notes', 'images'], 'readonly');
    const notes = transaction.objectStore('notes').getAll();
    const images = transaction.objectStore('images');
    const paths = images.getAllKeys();
    const blobs = images.getAll();
    transaction.onabort = () => reject(transaction.error || new Error('Archive read failed'));
    transaction.oncomplete = () => resolve({
      notes: notes.result,
      images: new Map(paths.result.map((path, i) => [path, blobs.result[i]])),
    });
  });
}

// どちらかの保存に失敗したら、clear も含めて両ストアを元に戻す。
function replaceArchive(database, archive) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['notes', 'images'], 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('Restore aborted'));
    const notes = transaction.objectStore('notes');
    const images = transaction.objectStore('images');
    try {
      notes.clear();
      images.clear();
      for (const note of archive.notes) notes.add(note);
      for (const [path, blob] of archive.images) images.add(blob, path);
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
}

// 他のタブが更新していれば、古い編集内容で上書きせずに中止する。
function writeNote(database, previous, next, attachments = []) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['notes', 'images'], 'readwrite');
    const store = transaction.objectStore('notes');
    const images = transaction.objectStore('images');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('Conflict'));

    function removeUnusedImage(path) {
      const count = store.index('imagePaths').count(path);
      count.onsuccess = () => {
        if (count.result === 0) images.delete(path);
      };
    }

    function commitChanges() {
      if (!next) {
        if (previous) store.delete(previous.id);
        // 未保存の新規メモを破棄する場合も、全画像から未参照のものを探す。
        const paths = images.getAllKeys();
        paths.onsuccess = () => paths.result.forEach(removeUnusedImage);
        return;
      }
      if (previous) store.put(next);
      else store.add(next);

      for (const [path, blob] of attachments) images.put(blob, path);
      for (const path of previous?.imagePaths || []) {
        if (!next.imagePaths.includes(path)) removeUnusedImage(path);
      }
    }

    if (!previous) return commitChanges();
    const request = store.get(previous.id);
    request.onsuccess = () => {
      // リストア後は同じ revision でも内容が異なることがある。
      const saved = request.result;
      if (!saved || saved.revision !== previous.revision ||
          saved.name !== previous.name || saved.markdown !== previous.markdown) {
        transaction.abort();
      } else {
        commitChanges();
      }
    };
  });
}
