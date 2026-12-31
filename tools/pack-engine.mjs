// Turns src/engine.html into a module the course can load. Run it after changing the engine.
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url); writeFileSync(new URL('js/engine-src.js', root), `// made by tools/pack-engine.mjs from src/engine.html\nexport default ${JSON.stringify(readFileSync(new URL('src/engine.html', root), 'utf8')).replace(/<\/(script)/g, '<\\/$1').replace(/<!--/g, '<\\!--')};\n`);
