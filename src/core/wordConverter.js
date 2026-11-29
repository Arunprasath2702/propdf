// Pure-JS bidirectional Word (.docx) <-> PDF converter using jszip, docx, pdf-lib, and pdfjs.
import JSZip from 'jszip';
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  PageBreak, AlignmentType, ImageRun
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/* ---------------- Lightweight pure-JS XML tree parser ---------------- */

const XML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"
};

function decodeEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X'
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return XML_ENTITIES[ent] ?? `&${ent};`;
  });
}

function parseAttributes(raw) {
  const attrs = {};
  const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function parseXml(xmlText) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>]+)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let m;

  while ((m = tokenRe.exec(xmlText))) {
    if (m.index > lastIndex) {
      const textChunk = decodeEntities(xmlText.slice(lastIndex, m.index));
      if (textChunk) {
        stack[stack.length - 1].children.push({ tag: '#text', text: textChunk });
      }
    }
    lastIndex = tokenRe.lastIndex;

    if (m[1] !== undefined) {
      stack[stack.length - 1].children.push({ tag: '#text', text: m[1] });
    } else if (m[2]) {
      const closeTag = m[2];
      while (stack.length > 1) {
        const popped = stack.pop();
        if (popped.tag === closeTag) break;
      }
    } else if (m[3]) {
      const node = {
        tag: m[3],
        attrs: parseAttributes(m[4] || ''),
        children: []
      };
      stack[stack.length - 1].children.push(node);
      if (!m[5]) stack.push(node);
    }
  }
  if (lastIndex < xmlText.length) {
    const tail = decodeEntities(xmlText.slice(lastIndex));
    if (tail) stack[stack.length - 1].children.push({ tag: '#text', text: tail });
  }
  return root;
}

function findChild(node, tag) {
  return node?.children?.find(c => c.tag === tag) || null;
}

function findChildren(node, tag) {
  return node?.children?.filter(c => c.tag === tag) || [];
}

function findDescendant(node, tag) {
  if (!node?.children) return null;
  for (const child of node.children) {
    if (child.tag === tag) return child;
    const hit = findDescendant(child, tag);
    if (hit) return hit;
  }
  return null;
}

function collectText(node) {
  if (!node) return '';
  if (node.tag === '#text') return node.text || '';
  if (!node.children) return '';
  return node.children.map(collectText).join('');
}

/* ---------------- Word (.docx) -> PDF ---------------- */

function parseHexColor(val, fallback = rgb(0.08, 0.1, 0.14)) {
  const clean = String(val || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean) || clean.toLowerCase() === 'auto') return fallback;
  const n = parseInt(clean, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function makeSafeEncoder(font) {
  const cache = new Map();
  return text => {
    let out = '';
    for (const ch of String(text || '')) {
      if (ch === '\t') { out += '    '; continue; }
      if (ch === '\u00A0') { out += ' '; continue; }
      if (cache.has(ch)) { out += cache.get(ch); continue; }
      let safe = ch;
      try {
        font.widthOfTextAtSize(ch, 10);
      } catch {
        safe = '?';
      }
      cache.set(ch, safe);
      out += safe;
    }
    return out;
  };
}

function styleDefaults(styleId) {
  const s = String(styleId || '').toLowerCase();
  if (s === 'title') return { fontSize: 22, bold: true, spaceBefore: 4, spaceAfter: 10 };
  if (s === 'subtitle') return { fontSize: 14, italic: true, spaceBefore: 0, spaceAfter: 10 };
  if (s.includes('heading1') || s === 'h1') return { fontSize: 18, bold: true, spaceBefore: 12, spaceAfter: 6 };
  if (s.includes('heading2') || s === 'h2') return { fontSize: 15, bold: true, spaceBefore: 10, spaceAfter: 5 };
  if (s.includes('heading3') || s === 'h3') return { fontSize: 13, bold: true, spaceBefore: 8, spaceAfter: 4 };
  if (/heading[4-6]/.test(s)) return { fontSize: 11.5, bold: true, spaceBefore: 6, spaceAfter: 3 };
  return { fontSize: 11, bold: false, italic: false, spaceBefore: 0, spaceAfter: 6 };
}

function extractParagraphModel(pNode, stylesMap) {
  const pPr = findChild(pNode, 'w:pPr');
  const pStyle = findChild(pPr, 'w:pStyle')?.attrs?.['w:val'] || '';
  const styleName = stylesMap[pStyle] || pStyle;
  const defaults = styleDefaults(styleName);

  const jc = findChild(pPr, 'w:jc')?.attrs?.['w:val'] || 'left';
  const spacing = findChild(pPr, 'w:spacing')?.attrs || {};
  const spaceBefore = spacing['w:before'] ? Number(spacing['w:before']) / 20 : defaults.spaceBefore;
  const spaceAfter = spacing['w:after'] ? Number(spacing['w:after']) / 20 : defaults.spaceAfter;
  const numPr = findChild(pPr, 'w:numPr');
  const indentLeft = findChild(pPr, 'w:ind')?.attrs?.['w:left']
    ? Number(findChild(pPr, 'w:ind').attrs['w:left']) / 20
    : (numPr ? 18 : 0);
  const pageBreakBefore = Boolean(findChild(pPr, 'w:pageBreakBefore'));

  const runs = [];
  const images = [];
  let hasPageBreak = pageBreakBefore;

  if (numPr) {
    runs.push({
      text: '• ',
      bold: true,
      italic: false,
      size: defaults.fontSize,
      color: rgb(0.15, 0.22, 0.34)
    });
  }

  const walkRunContainer = container => {
    for (const child of container.children || []) {
      if (child.tag === 'w:hyperlink') {
        walkRunContainer(child);
        continue;
      }
      if (child.tag !== 'w:r') continue;
      const rPr = findChild(child, 'w:rPr');
      const bNode = findChild(rPr, 'w:b');
      const iNode = findChild(rPr, 'w:i');
      const bold = bNode ? bNode.attrs['w:val'] !== '0' && bNode.attrs['w:val'] !== 'false' : defaults.bold;
      const italic = iNode ? iNode.attrs['w:val'] !== '0' && iNode.attrs['w:val'] !== 'false' : defaults.italic;
      const szVal = findChild(rPr, 'w:sz')?.attrs?.['w:val'];
      const size = szVal ? Math.max(7, Number(szVal) / 2) : defaults.fontSize;
      const color = parseHexColor(findChild(rPr, 'w:color')?.attrs?.['w:val']);

      for (const rc of child.children || []) {
        if (rc.tag === 'w:t') {
          runs.push({ text: collectText(rc), bold, italic, size, color });
        } else if (rc.tag === 'w:tab') {
          runs.push({ text: '    ', bold, italic, size, color });
        } else if (rc.tag === 'w:br') {
          if (rc.attrs['w:type'] === 'page') hasPageBreak = true;
          else runs.push({ text: '\n', bold, italic, size, color });
        } else if (rc.tag === 'w:drawing' || rc.tag === 'w:pict') {
          const blip = findDescendant(rc, 'a:blip');
          const rId = blip?.attrs?.['r:embed'];
          if (rId) {
            const extent = findDescendant(rc, 'wp:extent') || findDescendant(rc, 'a:ext');
            const cx = extent?.attrs?.cx ? Number(extent.attrs.cx) / 12700 : 220;
            const cy = extent?.attrs?.cy ? Number(extent.attrs.cy) / 12700 : 140;
            images.push({ rId, width: cx, height: cy });
          }
        }
      }
    }
  };

  walkRunContainer(pNode);
  return { runs, images, align: jc, spaceBefore, spaceAfter, indentLeft, hasPageBreak };
}

export async function wordToPdfBytes(docxBytes) {
  const bytes = docxBytes instanceof Uint8Array ? docxBytes : new Uint8Array(docxBytes);
  // Check ZIP PK header
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('Only modern .docx Word files are supported (legacy binary .doc files must be saved as .docx first).');
  }

  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid .docx archive: missing word/document.xml.');
  }

  const docXml = parseXml(await docFile.async('text'));
  const body = findDescendant(docXml, 'w:body');
  if (!body) throw new Error('Invalid .docx document: missing document body.');

  // Optional styles map
  const stylesMap = {};
  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    const stylesXml = parseXml(await stylesFile.async('text'));
    for (const st of findChildren(findDescendant(stylesXml, 'w:styles'), 'w:style')) {
      const id = st.attrs['w:styleId'];
      const name = findChild(st, 'w:name')?.attrs?.['w:val'];
      if (id && name) stylesMap[id] = name;
    }
  }

  // Optional relationships map for embedded images
  const relsMap = {};
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const relsXml = parseXml(await relsFile.async('text'));
    for (const rel of findChildren(findDescendant(relsXml, 'Relationships'), 'Relationship')) {
      if (rel.attrs.Id && rel.attrs.Target) {
        relsMap[rel.attrs.Id] = rel.attrs.Target.replace(/^\/+/, '');
      }
    }
  }

  // Section page size & margins
  const sectPr = findChild(body, 'w:sectPr');
  const pgSz = findChild(sectPr, 'w:pgSz')?.attrs || {};
  const pgMar = findChild(sectPr, 'w:pgMar')?.attrs || {};
  const pageWidth = pgSz['w:w'] ? Number(pgSz['w:w']) / 20 : 612;
  const pageHeight = pgSz['w:h'] ? Number(pgSz['w:h']) / 20 : 792;
  const marginTop = pgMar['w:top'] ? Number(pgMar['w:top']) / 20 : 54;
  const marginBottom = pgMar['w:bottom'] ? Number(pgMar['w:bottom']) / 20 : 54;
  const marginLeft = pgMar['w:left'] ? Number(pgMar['w:left']) / 20 : 54;
  const marginRight = pgMar['w:right'] ? Number(pgMar['w:right']) / 20 : 54;

  const pdfDoc = await PDFDocument.create();
  const fonts = {
    regular: await pdfDoc.embedFont(StandardFonts.Helvetica, { subset: true }),
    bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold, { subset: true }),
    italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique, { subset: true }),
    boldItalic: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique, { subset: true })
  };
  const encodeSafe = makeSafeEncoder(fonts.regular);
  const pickFont = (bold, italic) => {
    if (bold && italic) return fonts.boldItalic;
    if (bold) return fonts.bold;
    if (italic) return fonts.italic;
    return fonts.regular;
  };

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;
  const newPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    cursorY = pageHeight - marginTop;
  };

  const wrapParagraphLines = (runs, maxWidth) => {
    const lines = [[]];
    let lineW = 0;

    for (const run of runs) {
      const f = pickFont(run.bold, run.italic);
      const sz = run.size || 11;
      const safe = encodeSafe(run.text);
      const segments = safe.split('\n');

      segments.forEach((seg, segIdx) => {
        if (segIdx > 0) {
          lines.push([]);
          lineW = 0;
        }
        const tokens = seg.match(/\S+\s*|\s+/g) || [];
        for (const tok of tokens) {
          const w = f.widthOfTextAtSize(tok, sz);
          if (lineW > 0 && lineW + w > maxWidth && tok.trim()) {
            lines.push([]);
            lineW = 0;
          }
          const cleanTok = lineW === 0 ? tok.replace(/^\s+/, '') : tok;
          if (!cleanTok) continue;
          const cw = f.widthOfTextAtSize(cleanTok, sz);
          lines[lines.length - 1].push({ text: cleanTok, font: f, size: sz, color: run.color, width: cw });
          lineW += cw;
        }
      });
    }
    return lines;
  };

  const renderParagraphInto = async (pModel, xLeft, maxWidth, drawOnPage = true) => {
    if (pModel.hasPageBreak && drawOnPage && cursorY < pageHeight - marginTop - 4) {
      newPage();
    }
    if (drawOnPage) cursorY -= pModel.spaceBefore || 0;

    const lines = wrapParagraphLines(pModel.runs, Math.max(40, maxWidth - pModel.indentLeft));
    if (!lines.some(l => l.length) && !pModel.images.length) {
      if (drawOnPage) cursorY -= 12;
      return 12;
    }

    let totalHeight = pModel.spaceBefore || 0;
    for (const line of lines) {
      const maxSz = line.reduce((m, seg) => Math.max(m, seg.size), 11);
      const lineH = maxSz * 1.38;
      if (drawOnPage && cursorY - lineH < marginBottom) newPage();
      if (drawOnPage) {
        const lineWidth = line.reduce((s, seg) => s + seg.width, 0);
        let x = xLeft + pModel.indentLeft;
        if (pModel.align === 'center') x = xLeft + (maxWidth - lineWidth) / 2;
        else if (pModel.align === 'right') x = xLeft + maxWidth - lineWidth;
        const baselineY = cursorY - maxSz;
        for (const seg of line) {
          page.drawText(seg.text, { x, y: baselineY, size: seg.size, font: seg.font, color: seg.color });
          x += seg.width;
        }
        cursorY -= lineH;
      }
      totalHeight += lineH;
    }

    for (const imgRef of pModel.images) {
      const target = relsMap[imgRef.rId];
      if (!target) continue;
      const zipPath = target.startsWith('word/') ? target : `word/${target.replace(/^\.\//, '')}`;
      const mediaFile = zip.file(zipPath);
      if (!mediaFile) continue;
      try {
        const imgBytes = new Uint8Array(await mediaFile.async('uint8array'));
        const isPng = imgBytes[0] === 0x89 && imgBytes[1] === 0x50;
        const isJpg = imgBytes[0] === 0xff && imgBytes[1] === 0xd8;
        if (!isPng && !isJpg) continue;
        const embedded = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
        const scale = Math.min(1, maxWidth / Math.max(1, imgRef.width));
        const w = Math.max(20, imgRef.width * scale);
        const h = Math.max(20, imgRef.height * scale);
        if (drawOnPage) {
          if (cursorY - h < marginBottom) newPage();
          page.drawImage(embedded, { x: xLeft, y: cursorY - h, width: w, height: h });
          cursorY -= h + 6;
        }
        totalHeight += h + 6;
      } catch { /* skip unsupported image encoding */ }
    }

    if (drawOnPage) cursorY -= pModel.spaceAfter || 0;
    totalHeight += pModel.spaceAfter || 0;
    return totalHeight;
  };

  const printableWidth = Math.max(120, pageWidth - marginLeft - marginRight);

  for (const child of body.children || []) {
    if (child.tag === 'w:p') {
      const pModel = extractParagraphModel(child, stylesMap);
      await renderParagraphInto(pModel, marginLeft, printableWidth, true);
    } else if (child.tag === 'w:tbl') {
      const rows = findChildren(child, 'w:tr');
      if (!rows.length) continue;
      const colCount = Math.max(1, ...rows.map(r => findChildren(r, 'w:tc').length));
      const colW = printableWidth / colCount;
      const cellPad = 5;

      for (const row of rows) {
        const cells = findChildren(row, 'w:tc');
        let rowHeight = 20;
        const cellParagraphs = cells.map(tc =>
          findChildren(tc, 'w:p').map(p => extractParagraphModel(p, stylesMap))
        );

        // Measure cell heights first
        for (let c = 0; c < cellParagraphs.length; c++) {
          let h = cellPad * 2;
          for (const pm of cellParagraphs[c]) {
            const lines = wrapParagraphLines(pm.runs, Math.max(24, colW - cellPad * 2));
            h += lines.reduce((sum, ln) => sum + ln.reduce((m, s) => Math.max(m, s.size), 10) * 1.35, 0) + 4;
          }
          rowHeight = Math.max(rowHeight, h);
        }

        if (cursorY - rowHeight < marginBottom) newPage();
        const rowTop = cursorY;

        for (let c = 0; c < colCount; c++) {
          const cellX = marginLeft + c * colW;
          page.drawRectangle({
            x: cellX,
            y: rowTop - rowHeight,
            width: colW,
            height: rowHeight,
            borderColor: rgb(0.76, 0.81, 0.88),
            borderWidth: 0.75
          });
          let textY = rowTop - cellPad;
          for (const pm of cellParagraphs[c] || []) {
            const lines = wrapParagraphLines(pm.runs, Math.max(24, colW - cellPad * 2));
            for (const ln of lines) {
              const sz = ln.reduce((m, s) => Math.max(m, s.size), 10);
              let lx = cellX + cellPad;
              const by = textY - sz;
              for (const seg of ln) {
                page.drawText(seg.text, { x: lx, y: by, size: seg.size, font: seg.font, color: seg.color });
                lx += seg.width;
              }
              textY -= sz * 1.35;
            }
            textY -= 3;
          }
        }
        cursorY -= rowHeight;
      }
      cursorY -= 8;
    }
  }

  return pdfDoc.save({ useObjectStreams: false });
}

/* ---------------- PDF -> Word (.docx) ---------------- */

function buildPageParagraphsFromItems(items, styles = {}, bodySize = 11) {
  const mapped = items
    .filter(item => item.str && item.str.length > 0)
    .map(item => {
      const tx = item.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.max(6, Math.round((item.height || Math.hypot(tx[2], tx[3]) || 11) * 10) / 10);
      const fontDesc = `${item.fontName || ''} ${styles?.[item.fontName]?.fontFamily || ''}`;
      return {
        str: item.str,
        x: tx[4] || 0,
        y: tx[5] || 0,
        width: item.width || 0,
        fontSize,
        bold: /bold|black|heavy|semibold|demi/i.test(fontDesc),
        italic: /italic|oblique|slant/i.test(fontDesc)
      };
    });

  // Sort top-to-bottom (higher PDF Y first), then left-to-right
  mapped.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));

  const lines = [];
  for (const item of mapped) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(item.y - last.y) <= Math.max(3, last.fontSize * 0.45)) {
      last.items.push(item);
    } else {
      lines.push({ y: item.y, fontSize: item.fontSize, items: [item] });
    }
  }

  const paragraphs = [];
  let prevY = null;

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    const lineText = line.items.map(i => i.str).join(' ').trim();
    if (!lineText) continue;

    const avgSize = line.items.reduce((s, i) => s + i.fontSize, 0) / line.items.length;
    const isH1 = avgSize >= bodySize * 1.45;
    const isH2 = !isH1 && avgSize >= bodySize * 1.2;
    const isBullet = /^[•\-\*]\s+/.test(lineText);
    const spaceBefore = prevY !== null && (prevY - line.y) > avgSize * 1.7 ? 140 : 40;
    prevY = line.y;

    const runs = [];
    for (let idx = 0; idx < line.items.length; idx++) {
      const it = line.items[idx];
      const prev = idx > 0 ? line.items[idx - 1] : null;
      const gap = prev ? it.x - (prev.x + prev.width) : 0;
      const needsSpace = prev && gap > it.fontSize * 0.22 && !/\s$/.test(prev.str) && !/^\s/.test(it.str);
      runs.push(new TextRun({
        text: `${needsSpace ? ' ' : ''}${it.str}`,
        bold: it.bold || isH1 || isH2,
        italics: it.italic,
        size: Math.round(Math.min(36, Math.max(8, it.fontSize)) * 2)
      }));
    }

    paragraphs.push(new Paragraph({
      heading: isH1 ? HeadingLevel.HEADING_1 : isH2 ? HeadingLevel.HEADING_2 : undefined,
      bullet: isBullet ? { level: 0 } : undefined,
      spacing: { before: spaceBefore, after: 80 },
      alignment: AlignmentType.LEFT,
      children: runs
    }));
  }

  return paragraphs;
}

export async function pdfToWordBytes(pdfjsDoc, options = {}) {
  const {
    mode = 'editable',
    pageNumbers = null,
    renderPagePng = null,
    title = 'Converted PDF'
  } = options;

  const total = pdfjsDoc.numPages;
  const pages = Array.isArray(pageNumbers) && pageNumbers.length
    ? pageNumbers.filter(n => n >= 1 && n <= total)
    : Array.from({ length: total }, (_, i) => i + 1);

  const children = [];

  if (mode === 'layout' && typeof renderPagePng === 'function') {
    for (let idx = 0; idx < pages.length; idx++) {
      const n = pages[idx];
      const { data, width, height } = await renderPagePng(n);
      const targetW = 600;
      const targetH = Math.round((targetW * height) / Math.max(1, width));
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            data,
            transformation: { width: targetW, height: targetH },
            type: 'png'
          })
        ]
      }));
      if (idx < pages.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    }
  } else {
    // Estimate body font size across sampled pages
    const allSizes = [];
    const pageContents = [];
    for (const n of pages) {
      const page = await pdfjsDoc.getPage(n);
      const content = await page.getTextContent();
      pageContents.push({ n, content });
      for (const it of content.items) {
        if (!it.str?.trim()) continue;
        const h = it.height || Math.hypot(it.transform?.[2] || 0, it.transform?.[3] || 0);
        if (h > 4) allSizes.push(h);
      }
    }
    allSizes.sort((a, b) => a - b);
    const bodySize = allSizes.length ? allSizes[Math.floor(allSizes.length * 0.5)] : 11;

    for (let idx = 0; idx < pageContents.length; idx++) {
      const { content } = pageContents[idx];
      const paras = buildPageParagraphsFromItems(content.items, content.styles, bodySize);
      if (paras.length) children.push(...paras);
      else children.push(new Paragraph({ children: [new TextRun('')] }));

      if (idx < pageContents.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    }
  }

  const doc = new Document({
    title,
    sections: [{
      properties: {
        page: {
          margin: { top: 720, right: 720, bottom: 720, left: 720 }
        }
      },
      children
    }]
  });

  const buffer = await Packer.toArrayBuffer(doc);
  return new Uint8Array(buffer);
}
