# BACKLOG — prossimi sviluppi

Coda di idee per lo sviluppo incrementale di Bioma 3D. Il job giornaliero
(automazione OpenCode, vedi `AGENTS.md`) prende il **primo item non spuntato**
di questo file, apre una issue GitHub, lo implementa e lo chiude. Se un item e'
troppo grande, lo spezza in sotto-item qui sotto e completa solo il primo.

Regole: un solo sviluppo per run, scope piccolo/medio, test verdi, nessuna
dipendenza esterna, bump di versione (`package.json` patch + `js/version.js`
rigenerato dalla build), commit **e push su `main`** (ogni sviluppo pubblica
sul live e avvia la CI; mai `git push --force`).

## Coda attiva

- [x] **Accessibilita': navigazione da tastiera e focus** (issue #46,
  2026-12-31) - focus visibile su tutti i controlli, ordine di tab logico,
  scorciatoie tastiera per i pannelli principali (K = Sfida), focus trap nelle
  modali, `prefers-reduced-motion` rispettato (camera/animazioni), etichette
  ARIA, contrasto WCAG AA sui testi HUD, target touch >= 34px.
- [ ] **i18n: completare le stringhe EN residue** — tradurre `runHints` e i
  motivi di fallimento della Sfida (`js/scenarios.js`, `js/harmony.js`),
  verificare che la guida EN sia il piu' possibile fedele all'IT e che nessun
  toast/pannello resti in italiano con lingua EN (caccia automatica alle stringhe
  hardcoded), test in `temp/check-i18n.mjs` + browser-smoke.
- [ ] **Profondita' ecologica: successione vegetale** — competizione tra
  vegetazione/risorse per luce/acqua, patch di terreno che si arricchiscono o
  si impoveriscono nel tempo; test headless + balance gate.
- [ ] **Profondita' ecologica: migrazioni stagionali** — spostamenti guidati dal
  seed/clima (es. stormi, banchi di pesci, branchi) con effetti sulla
  distribuzione; nessun bump di save se derivato, altrimenti `SAVE_VERSION`.
- [ ] **Giocabilita': achievement e obiettivi Sfida** — obiettivi progressivi,
  badge sbloccabili e riepilogo a fine scenario, persistiti in localStorage
  come la progressione Sfida; test + check browser.
- [ ] **Mondo e atmosfera: sentieri e tracce** — piste visibili create dal
  passaggio di prede/predatori (decadono col tempo), piu' dettagli stagionali.
- [ ] **Analisi: grafici popolazione nel tempo** — serie storiche prede/predatori/
  necrofagi con mini-grafico nel pannello o nella cronaca, derive dal modello
  headless; nessuna dipendenza grafica esterna.
- [ ] **Robustezza: test di compatibilita' save** — round-trip completi per la
  versione corrente e default per campi mancanti, piu' casi in
  `tests/smoke/*.mjs`.

## Nuove idee (aggiunte dal job o dall'utente)

- (aggiungi qui le prossime idee)
