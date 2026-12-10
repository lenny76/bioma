// Hook di risoluzione per i test: reindirizza 'three' e './scene.js' agli stub headless.
const stubs = new URL('./stubs/', import.meta.url);
export function resolve(specifier, context, next) {
  if (specifier === 'three') return { url: new URL('three.mjs', stubs).href, shortCircuit: true };
  if (specifier === './scene.js') return { url: new URL('scene.mjs', stubs).href, shortCircuit: true };
  return next(specifier, context);
}
