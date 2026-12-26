// Sincronizzazione pannelli su mobile: uno solo aperto alla volta e chiusura
// di tutti quando si apre una modale (guida / Sfida). I moduli registrano qui
// il proprio closer a load-time: nessun import circolare tra ui-*.js.
const closers = new Map();

export function registerPanel(name, close) { closers.set(name, close); }

function isMobilePanels() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
}

// chiude gli altri pannelli solo se siamo su layout mobile (su desktop possono
// restare affiancati: cellula a destra, evoluzione a destra, cronaca a sinistra)
export function closeOtherPanels(name) {
  if (!isMobilePanels()) return;
  for (const [k, fn] of closers) if (k !== name) fn();
}

export function closePanelsOnMobile() {
  if (!isMobilePanels()) return;
  for (const fn of closers.values()) fn();
}
