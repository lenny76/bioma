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
- [x] **i18n: completare le stringhe EN residue** (issue #47, 2027-01-01) —
  tradotti a schermo `runHints` e i motivi del gate (regole in `js/i18n.js`, il
  modello resta IT), guida EN riscritta fedele all'IT (Evoluzione, Cronaca,
  Stagni/fauna/landmark; IT corretta da info stale), caccia alle stringhe
  hardcoded (canvas evoluzione, pannello cellula morta, meteo HUD Sfida, cronaca
  stagioni EN, pulsanti +Predatore/+Necrofago), test headless
  `tests/smoke/12-i18n.mjs` + browser-smoke.
- [x] **Profondita' ecologica: successione vegetale** (issue #48, 2027-01-02) -
  fertilità del suolo per cella (fSoil, effimera) in `js/veg.js`: si arricchisce
  sotto copertura (più in fretta con pioggia e carcasse), si erode per pascolo
  eccessivo e siccità, ombreggiamento dei vicini (competizione per la luce);
  capacità portante effettiva = base × fertilità (patch che cambiano nel tempo);
  parametri in `CFG.eco.succession`, test `tests/smoke/04o-succession.mjs` +
  browser-smoke, balance gate verde.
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

- **Accessibilita': scala testo HUD e modalita' alto contrasto** — due
  preferenze leggere (es. 100%/115%/130% e palette alto contrasto) persistite in
  localStorage, applicate via CSS custom properties a HUD/pannelli/bottoni;
  rispetto del layout mobile e test di contrasto >= 7:1 in browser-smoke.
- **Audio: slider volume e preferenza persistita** — il toggle M resta muto
  rapido, in piu' uno slider volume (0-100%) nella barra comandi con valore
  salvato in localStorage e applicato al master gain di `js/audio.js`; check
  browser che il volume sopravviva al reload.
- **Dati: export/import del mondo su file JSON** - pulsante nella guida/menu per
  scaricare il save corrente (già serializzato da `js/savefmt.js`) come file e
  ricaricarlo da file locale con validazione `savefmt` (stesso seed, nessuna
  dipendenza); utile per backup e condivisione, test headless su round-trip.
- **Accessibilita': marker eventi e minimappa distinguibili dal colore** - oltre
  alla tinta, forme/simboli dedicati (fuoco, focolaio, cella temporalesca) in
  HUD/bussola/minimappa e legenda con pattern, per daltonismo; check in
  browser-smoke che i marker abbiano etichette/forme distinte.
- (aggiungi qui le prossime idee)
