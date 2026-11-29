import { cp, mkdir, access, copyFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const dirCopies = [
  {
    src: path.join(root, 'node_modules', 'pdfjs-dist', 'cmaps'),
    dest: path.join(root, 'public', 'cmaps'),
    label: 'cmaps'
  },
  {
    src: path.join(root, 'node_modules', 'pdfjs-dist', 'standard_fonts'),
    dest: path.join(root, 'public', 'standard_fonts'),
    label: 'standard_fonts'
  },
  {
    src: path.join(root, 'node_modules', 'tesseract.js-core'),
    dest: path.join(root, 'public', 'tesseract', 'core'),
    label: 'tesseract-core'
  }
];

for (const item of dirCopies) {
  try {
    await access(item.src);
    await mkdir(item.dest, { recursive: true });
    await cp(item.src, item.dest, { recursive: true, force: true });
    console.log(`Copied ${item.label} to ${item.dest}`);
  } catch (err) {
    console.warn(`Could not copy ${item.label}:`, err.message);
  }
}

const fileCopies = [
  {
    src: path.join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'),
    dest: path.join(root, 'public', 'tesseract', 'worker.min.js'),
    label: 'tesseract worker'
  },
  {
    src: path.join(root, 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'),
    dest: path.join(root, 'public', 'tesseract', 'lang', 'eng.traineddata.gz'),
    label: 'tesseract eng data'
  }
];

for (const item of fileCopies) {
  try {
    await access(item.src);
    await mkdir(path.dirname(item.dest), { recursive: true });
    await copyFile(item.src, item.dest);
    console.log(`Copied ${item.label} to ${item.dest}`);
  } catch (err) {
    console.warn(`Could not copy ${item.label}:`, err.message);
  }
}
