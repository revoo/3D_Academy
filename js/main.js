import { App } from './app.js';
import './lessons-new.js';
import './lessons-more.js';
import './lessons-shaders.js';
import { UI } from './ui.js';
const $ = id => document.getElementById(id), show = why => { $('blocked').hidden = false; $('blockedWhy').textContent = why; };
let seen = 0; window.errs = [];
const onError = m => { window.errs.push(m); if (seen++ < 5) console.error(m); if (m.startsWith('GPU device lost')) show('The graphics device stopped responding. Reload the page to start again. ' + m); };
window.ready = App.create($('view'), onError).then(app => { window.app = app; window.ui = new UI(app); return true; }).catch(e => { window.errs.push(e.stack || String(e)); show(e.message === 'no-webgpu' ? 'Your browser does not offer it.' : e.message === 'no-adapter' ? 'Your browser has WebGPU, but could not find a graphics processor to use.' : 'It started but failed: ' + e.message); return false; });
