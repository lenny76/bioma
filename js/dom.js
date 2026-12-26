// Helper DOM minimale (solo browser). Tenuto fuori da config.js, che resta
// headless puro (nessun riferimento a document/window): i test Node e la
// simulazione server importano config.js senza stub DOM.
export const $ = id => document.getElementById(id);
