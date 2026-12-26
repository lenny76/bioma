// toast di feedback (#toast): vocazione singola, si spegne da solo
import { $ } from './dom.js';

let toastT = null;
export function toast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}
