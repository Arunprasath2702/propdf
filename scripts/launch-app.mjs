// Launch PRO PDF as a standalone desktop app window (Chrome or Edge --app mode).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const PORT = Number(process.env.OPEN_PDF_PORT || 41731);
const APP_URL = `http://127.0.0.1:${PORT}/`;

async function isServerReady() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/__health`);
    return res.ok;
  } catch {
    return false;
  }
}

function ensureBuilt() {
  const indexHtml = path.join(rootDir, 'dist', 'index.html');
  if (fs.existsSync(indexHtml)) return;
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, ['run', 'build'], { cwd: rootDir, stdio: 'inherit', shell: process.platform === 'win32' });
}

async function ensureServer() {
  if (await isServerReady()) return;
  const child = spawn(process.execPath, [path.join(__dirname, 'app-server.mjs')], {
    cwd: rootDir,
    detached: true,
    windowsHide: true,
    stdio: 'ignore'
  });
  child.unref();

  for (let i = 0; i < 40; i++) {
    if (await isServerReady()) return;
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for PRO PDF app server.');
}

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

ensureBuilt();
await ensureServer();

const browser = findBrowserExecutable();
if (!browser) {
  throw new Error('No Chromium-based browser (Chrome or Microsoft Edge) found to open the desktop app window.');
}

const profileDir = path.join(process.env.LOCALAPPDATA || rootDir, 'ProPDF', 'AppProfile');
fs.mkdirSync(profileDir, { recursive: true });

const appProcess = spawn(browser, [
  `--app=${APP_URL}`,
  `--user-data-dir=${profileDir}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1360,860'
], {
  cwd: rootDir,
  detached: true,
  stdio: 'ignore'
});
appProcess.unref();
