let pdfLibraries;

function loadPdfScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

async function loadPdfLibraries() {
  await loadPdfScript('libs/pdfmake/build/pdfmake.memoquil.min.js');
  await loadPdfScript('libs/html-to-pdfmake/browser.js');
  await loadPdfScript('libs/biz-udpgothic/vfs.js');
  await loadPdfScript('libs/biz-udgothic/vfs.js');
}

// ブラウザの pre と同じく、半角 8 桁ごとのタブ位置まで空白を補う。
function expandCodeTabs(text) {
  if (!text.includes('\t')) return text;
  let column = 0;
  let result = '';
  for (const char of text) {
    if (char === '\t') {
      const spaces = 8 - column % 8;
      result += ' '.repeat(spaces);
      column += spaces;
    } else {
      result += char;
      if (char === '\n') column = 0;
      else column += /[\x00-\x7f\uff61-\uff9f]/.test(char) ? 1 : 2;
    }
  }
  return result;
}

function preparePdfCode(page) {
  // コードブロックには pre の文字サイズと行間を適用する。
  for (const code of page.querySelectorAll('pre > code')) {
    code.replaceWith(expandCodeTabs(code.textContent));
  }
}

// 子リストなどが続くと html-to-pdfmake は li の直下を縦に並べる。
// 太字、インラインコード、その後の句読点は同じ段落にまとめておく。
function preparePdfLists(page) {
  const blocks = 'p, ul, ol, pre, blockquote, table, div, img, hr, h1, h2, h3, h4, h5, h6';
  for (const item of page.querySelectorAll('li')) {
    if (![...item.children].some((child) => child.matches(blocks))) continue;
    let paragraph = null;
    for (const node of [...item.childNodes]) {
      if (node.nodeType === Node.ELEMENT_NODE && node.matches(blocks)) {
        paragraph = null;
        continue;
      }
      if (!paragraph) {
        if (node.nodeType === Node.TEXT_NODE && !node.data.trim()) {
          node.remove();
          continue;
        }
        paragraph = document.createElement('div');
        node.before(paragraph);
      }
      paragraph.append(node);
    }

    // 末尾に子リストがあると、変換時にそれ以前の段落が一行に連結される。
    const last = item.lastElementChild;
    if (item.childElementCount > 2 && last.matches('ul, ol, table, img')) {
      const group = document.createElement('div');
      while (item.firstChild !== last) group.append(item.firstChild);
      last.before(group);
    }
  }
}

// A4 の余白内に収める。小さな画像は原寸より大きくしない。
function sizePdfImage(image, width, height, centered) {
  const scale = Math.min(0.75, 505 / width, 730 / height);
  image.dataset.pdfmake = JSON.stringify({
    width: width * scale,
    height: height * scale,
    alignment: centered ? 'center' : 'left',
  });
}

function pngDataUrl(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function preparePdfImage(image) {
  try {
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    if (!/^data:image\/(png|jpeg);base64,/i.test(image.src)) {
      image.src = pngDataUrl(image, naturalWidth, naturalHeight);
    }
    sizePdfImage(image, naturalWidth, naturalHeight, false);
  } catch {
    image.replaceWith(document.createTextNode(image.alt || 'Image unavailable'));
  }
}

// Mermaid の HTML ラベルを含む図もブラウザで描画してから PDF に入れる。
async function preparePdfDiagram(svg) {
  const { width, height } = svg.viewBox.baseVal;
  const scale = Math.min(3, 2400 / Math.max(width, height));
  svg.setAttribute('width', width * scale);
  svg.setAttribute('height', height * scale);
  svg.style.maxWidth = 'none';
  const image = new Image();
  const source = new XMLSerializer().serializeToString(svg);
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
  await image.decode();
  image.src = pngDataUrl(image, width * scale, height * scale);
  sizePdfImage(image, width, height, true);
  svg.replaceWith(image);
}

async function createNotePdf(markdown, name) {
  pdfLibraries ??= loadPdfLibraries().catch((error) => {
    pdfLibraries = null;
    throw error;
  });
  await pdfLibraries;

  // 表示中の画面を変更せず、編集中の原文でも同じ描画処理を使う。
  const page = document.createElement('div');
  page.style.cssText = 'position:fixed;left:-10000px;top:0;width:674px;visibility:hidden';
  page.append(renderMarkdown(markdown));
  document.body.append(page);
  try {
    for (const checkbox of page.querySelectorAll('input')) {
      checkbox.replaceWith(document.createTextNode(checkbox.checked ? '[x] ' : '[ ] '));
    }
    for (const image of page.querySelectorAll('img')) await preparePdfImage(image);
    await drawDiagrams(page);
    for (const svg of page.querySelectorAll('.mermaid-diagram > svg')) {
      await preparePdfDiagram(svg);
    }
    preparePdfCode(page);
    preparePdfLists(page);
    const content = htmlToPdfmake(page.innerHTML, {
      defaultStyles: {
        // 本文 11pt を基準に、表示モードの見出しの比率に近づける。
        h1: { fontSize: 22 },
        h2: { fontSize: 16.5 },
        h3: { fontSize: 13 },
        h4: { fontSize: 11 },
        h5: { fontSize: 10 },
        h6: { fontSize: 9 },
        ol: { marginLeft: 16 },
        ul: { marginLeft: 16 },
        li: { lineHeight: 1.7 },
        pre: { font: 'BIZMono', fontSize: 11, lineHeight: 1.7, margin: [0, 11, 0, 11] },
        code: { font: 'BIZMono' },
        blockquote: { color: '#546273', marginLeft: 16 },
        a: { color: '#14569e' },
      },
    });
    return await pdfMake.createPdf({
      info: { title: name },
      pageSize: 'A4',
      pageMargins: [45, 50, 45, 50],
      defaultStyle: { font: 'BIZ', fallbackFont: 'BIZMono', fontSize: 11, lineHeight: 1.4 },
      content: content || '',
    }).getBlob();
  } finally {
    page.remove();
  }
}
