// All stations of the light train in one place, plus the line map that is shown at the top of each of its lessons.
import { el, esc } from '../ui.js';
import { LESSONS } from '../lessons.js';
import { skyBenches, skyWidgets } from './sky.js';
import { pondBenches, pondWidgets } from './pond.js';
import { glassBenches } from './glass.js';
import { milkBenches } from './milk.js';
import { bentBenches, bentWidgets } from './bent.js';
import { doorBenches, doorWidgets } from './doors.js';
import { lensBenches, lensWidgets } from './lens.js';
import { caseBenches, caseWidgets } from './suitcase.js';
import { screenBenches, screenWidgets } from './screen.js';
import { eyeBenches, eyeWidgets } from './eye.js';
import { twoBenches, twoWidgets } from './twoeyes.js';
import { rideBenches, rideWidgets } from './ride.js';
export const lightBenches = Object.assign({}, skyBenches, pondBenches, glassBenches, milkBenches, bentBenches, doorBenches, lensBenches, caseBenches, screenBenches, eyeBenches, twoBenches, rideBenches);
export const lightWidgets = Object.assign({}, skyWidgets, pondWidgets, bentWidgets, doorWidgets, lensWidgets, caseWidgets, screenWidgets, eyeWidgets, twoWidgets, rideWidgets);
// the line map: one dot for each station, filled when its challenge is done
export function lineMap(ui) {
  const S = LESSONS.filter(l => l.stop), k = S.findIndex(l => l.id === ui.L.id), box = el(`<nav class="stations" aria-label="Stations of the light train"><ol>${S.map((l, i) => `<li class="${i < k ? 'past' : i === k ? 'here' : ''}${ui.done[l.id] ? ' done' : ''}"><button data-id="${l.id}" title="${esc(l.title)}" aria-label="Station ${i + 1}: ${esc(l.title)}${ui.done[l.id] ? ', challenge complete' : ''}" ${i === k ? 'aria-current="page"' : ''}><i></i></button></li>`).join('')}</ol><p>Station ${k + 1} of ${S.length}: ${esc(S[k].stop)}</p></nav>`), p = box.querySelector('p'), here = p.textContent;
  box.onclick = e => { const b = e.target.closest('button'); if (b) ui.goto(b.dataset.id); }; box.onpointerover = e => { const b = e.target.closest('button'); if (b) { const i = S.findIndex(l => l.id === b.dataset.id); p.textContent = `Station ${i + 1}: ${S[i].title}`; } }; box.onpointerleave = () => { p.textContent = here; }; return box;
}
