// Drive the running app through Chrome DevTools Protocol for a UI smoke test.
const CDP_HTTP = process.env.CDP_HTTP || 'http://127.0.0.1:9222';
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:5173/';
const PDF = 'C:/Users/DELL/Downloads/Arunprasath_Resume_Updated.pdf';

const targets = await (await fetch(`${CDP_HTTP}/json`)).json();
let page = targets.find(t => t.type === 'page' && t.url.startsWith(APP_URL));
if (!page) page = targets.find(t => t.type === 'page');
if (!page) throw new Error('App page not found');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let id = 0;
const pending = new Map();
const exceptions = [];
ws.onmessage = e => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
  if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.text);
};
function send(method, params = {}) {
  const n = ++id;
  ws.send(JSON.stringify({ id: n, method, params }));
  return new Promise((resolve, reject) => pending.set(n, { resolve, reject }));
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

await send('Runtime.enable');
await send('DOM.enable');
if (!page.url.startsWith(APP_URL)) {
  await send('Page.enable');
  await send('Page.navigate', { url: APP_URL });
  await wait(2000);
}

// Load a real PDF into the file input.
const { root } = await send('DOM.getDocument');
const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
await send('DOM.setFileInputFiles', { nodeId, files: [PDF] });
await wait(2500);

const loaded = await evaluate(`({
  pages: document.querySelectorAll('.page-wrap').length,
  count: document.getElementById('page-count').textContent,
  status: document.getElementById('status-message').textContent,
  thumbs: document.querySelectorAll('.thumb-item').length,
  saveDisabled: document.getElementById('btn-save').disabled
})`);
console.log('LOADED', JSON.stringify(loaded));
if (loaded.pages < 1) throw new Error('PDF pages were not rendered');
if (loaded.saveDisabled) throw new Error('Save button is disabled after opening a PDF');

// Exercise all ribbon tabs.
for (const tab of ['Comment', 'Edit', 'Page', 'Organize', 'Forms', 'Convert', 'Home']) {
  await evaluate(`document.querySelector('.tab[data-tab="${tab.toLowerCase()}"]').click()`);
  await wait(80);
}
const tabs = await evaluate(`Array.from(document.querySelectorAll('.tab')).map(t => ({name: t.textContent, active: t.classList.contains('active')}))`);
console.log('TABS', JSON.stringify(tabs));

// Search test.
await evaluate(`(() => { document.querySelector('[data-side="search"]').click(); const i=document.getElementById('search-input'); i.value='ARUNPRASATH'; document.getElementById('btn-search').click(); })()`);
await wait(1500);
const search = await evaluate(`({ results: document.querySelectorAll('.result-item').length, hits: document.querySelectorAll('.search-hit').length, status: document.getElementById('status-message').textContent })`);
console.log('SEARCH', JSON.stringify(search));
if (search.results < 1) throw new Error('Search did not find text');

// Annotation gesture: select Highlight, drag over the page overlay.
await evaluate(`document.querySelector('.tab[data-tab="comment"]').click(); [...document.querySelectorAll('#ribbon .btn')].find(b=>b.textContent==='Highlight').click()`);
await wait(120);
const rect = await evaluate(`(() => { const r=document.querySelector('.page-overlay').getBoundingClientRect(); return {x:r.x+r.width*0.2,y:r.y+r.height*0.15,w:r.width*0.5,h:r.height*0.02}; })()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
for (let i = 1; i <= 6; i++) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + (rect.w * i / 6), y: rect.y + (rect.h * i / 6) });
}
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + rect.w, y: rect.y + rect.h, button: 'left', clickCount: 1 });
await wait(700);
const anno = await evaluate(`({ annos: document.querySelectorAll('.anno').length, comments: document.getElementById('comments-panel').textContent.trim().length })`);
console.log('ANNOTATION', JSON.stringify(anno));

// Select and delete the annotation, then undo the deletion.
await evaluate(`[...document.querySelectorAll('#ribbon .btn')].find(b=>b.textContent==='Select').click()`);
await wait(100);
const beforeDelete = await evaluate(`document.querySelectorAll('.anno').length`);
const annoRect = await evaluate(`(() => { const r=document.querySelector('.anno').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: annoRect.x, y: annoRect.y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: annoRect.x, y: annoRect.y, button: 'left', clickCount: 1 });
await wait(150);
await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}))`);
await wait(400);
const deleted = await evaluate(`document.querySelectorAll('.anno').length`);
console.log('DELETED', { before: beforeDelete, after: deleted });
if (deleted !== beforeDelete - 1) throw new Error('Delete did not remove the selected annotation');
await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))`);
await wait(900);
const restored = await evaluate(`document.querySelectorAll('.anno').length`);
console.log('RESTORED', restored);
if (restored !== beforeDelete) throw new Error('Undo did not restore the annotation');

// Apply the annotation and confirm the document rebuilds.
await evaluate(`document.querySelector('.tab[data-tab="edit"]').click(); [...document.querySelectorAll('#ribbon .btn')].find(b=>b.textContent==='Apply annotations').click()`);
await wait(1800);
const after = await evaluate(`({ annos: document.querySelectorAll('.anno').length, pages: document.querySelectorAll('.page-wrap').length, dirty: document.getElementById('btn-save').textContent })`);
console.log('AFTER_APPLY', JSON.stringify(after));

// Signature: create, place, select, delete, then undo.
await evaluate(`(() => { document.querySelector('.tab[data-tab="forms"]').click(); [...document.querySelectorAll('#ribbon .btn')].find(b=>b.textContent==='Add signature').click(); })()`);
await wait(250);
await evaluate(`[...document.querySelectorAll('.modal button')].find(b=>b.textContent==='Type').click()`);
await wait(100);
await evaluate(`(() => { const i=document.querySelector('.modal input[type=text]'); i.value='Jane Doe'; i.dispatchEvent(new Event('input',{bubbles:true})); [...document.querySelectorAll('.modal-actions .btn')].find(b=>b.textContent==='Use signature').click(); })()`);
await wait(350);
const place = await evaluate(`(() => { const r=document.querySelector('.page-overlay').getBoundingClientRect(); return {x:r.x+r.width*0.55,y:r.y+r.height*0.55}; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: place.x, y: place.y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: place.x, y: place.y, button: 'left', clickCount: 1 });
await wait(600);
const sigPlaced = await evaluate(`document.querySelectorAll('.anno-image').length`);
console.log('SIGNATURE_PLACED', sigPlaced);
if (sigPlaced < 1) throw new Error('Signature was not placed');
const sigRect = await evaluate(`(() => { const r=document.querySelector('.anno-image').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sigRect.x, y: sigRect.y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sigRect.x, y: sigRect.y, button: 'left', clickCount: 1 });
await wait(150);
await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}))`);
await wait(350);
const sigDeleted = await evaluate(`document.querySelectorAll('.anno-image').length`);
console.log('SIGNATURE_DELETED', sigDeleted);
if (sigDeleted !== sigPlaced - 1) throw new Error('Signature deletion failed');
await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))`);
await wait(900);
const sigRestored = await evaluate(`({ img: document.querySelectorAll('.anno-image').length, wrap: document.querySelectorAll('.anno-image-wrap').length, anno: document.querySelectorAll('.anno').length, toast: document.getElementById('toast').textContent })`);
console.log('SIGNATURE_RESTORED', JSON.stringify(sigRestored));
if (sigRestored.img !== sigPlaced) throw new Error('Signature undo failed');

console.log('EXCEPTIONS', JSON.stringify(exceptions));
if (exceptions.length) throw new Error('Runtime exceptions observed');
console.log('\nBrowser UI smoke test passed.');
ws.close();
