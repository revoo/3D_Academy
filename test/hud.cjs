// The key list and the stats, used with real keys and clicks. usage: node hud.cjs
const { open } = require('./run.cjs');
(async () => {
  const { p, close } = await open('index.html#shadows', { width: 1440, height: 900 }, p => p.route(/fonts/, r => r.abort())); await p.evaluate(() => window.ready); await p.evaluate(() => { app.quality = .3; });
  const fails = [], ok = (n, x) => { console.log(x ? 'ok  ' : 'FAIL', n); if (!x) fails.push(n); }, vis = s => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.offsetHeight > 0; }, s), text = s => p.evaluate(s => document.querySelector(s).innerText.replace(/\s+/g, ' '), s);
  ok('keys are shown at first, stats are not', await vis('#keylist') && !await vis('#statbox'));
  await p.keyboard.down('w'); ok('W lights up', await p.evaluate(() => [...document.querySelectorAll('#keylist .down')].map(e => e.textContent).join() === 'W')); await p.keyboard.up('w'); ok('and goes dark again', await p.evaluate(() => !document.querySelector('#keylist .down')));
  await p.keyboard.press('h'); ok('H hides the keys', !await vis('#keylist')); await p.keyboard.press('h'); ok('H brings them back', await vis('#keylist'));
  await p.click('#keylist button'); ok('Hide button', !await vis('#keylist')); await p.click('#bar [data-a=keys]'); ok('Keys button in the bar', await vis('#keylist'));
  ok('the bar has one row', await p.evaluate(() => document.getElementById('bar').offsetHeight < 60));
  console.log('     strip height', await p.evaluate(() => document.getElementById('keylist').offsetHeight + ' of ' + document.getElementById('stage').offsetHeight));
  await p.keyboard.press('i'); await p.waitForTimeout(1200); ok('I shows the stats', /^FPS \d+/.test(await text('#statbox dl')));
  await p.click('#statbox [data-m]'); for (const b of await p.$$('#statbox .menu input:not(:checked)')) await b.click(); await p.click('#statbox [data-m]'); await p.waitForTimeout(1500); console.log('    ', await text('#statbox dl')); console.log('    ', await text('.bigs'), '|', await text('#gpuLead'));
  const box = async () => (await p.$('#statbox')).boundingBox(), a = await box(); await p.mouse.move(a.x + 30, a.y + 24); await p.mouse.down(); await p.mouse.move(a.x - 270, a.y + 44, { steps: 4 }); await p.mouse.up(); const b = await box(); ok('stats can be dragged', Math.abs(b.x - a.x + 300) < 3 && Math.abs(b.y - a.y - 20) < 3);
  for (const [id, lab, want] of [['doors', 0, 'W A S D Move'], ['lens', 1, ''], ['sh-pixel', 0, ''], ['visual-maker', 0, ''], ['triangles', 0, 'Shoot']]) { const t = await p.evaluate(([id, lab]) => { ui.goto(id); ui.useLab(lab); const k = document.getElementById('keylist'); return k.hidden ? '' : k.innerText.replace(/\s+/g, ' '); }, [id, lab]); ok(`keys in ${id}: ${t || 'none'}`, want ? t.includes(want) : !t); }
  await p.evaluate(() => app.setCam('free')); ok('flying shows E and Q', (await text('#keylist')).includes('Up and down')); await p.evaluate(() => app.setCam('first'));
  await p.keyboard.press('h'); await p.reload(); await p.evaluate(() => window.ready); ok('choices are kept after a reload', !await vis('#keylist') && await vis('#statbox') && await p.evaluate(() => ui.hud.pick.length > 10));
  const e = await p.evaluate(() => errs); ok('no errors ' + e.join(' '), !e.length); console.log(fails.length ? fails.length + ' FAILED' : 'all fine'); await close();
})();
