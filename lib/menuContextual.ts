// Decide si el menú contextual (click derecho) sigue disponible sobre un
// elemento. Se bloquea en el resto de la página como disuasión para que no sea
// trivial explorar el código desde el navegador.
//
// Importante: esto NO es seguridad. Cualquiera abre las herramientas de
// desarrollo con F12 o lee el HTML servido. Por eso en el cliente no va nunca
// nada sensible: el ticket de Mercado Público y DATABASE_URL se leen solo en el
// servidor o en la ingesta.
//
// Queda en lib/ y no dentro del componente para poder probarla sin un DOM: el
// componente solo engancha el evento.

/**
 * Dónde se respeta el menú contextual: enlaces con destino (para "abrir en una
 * pestaña nueva" y "copiar enlace") y todo lo que se escribe o se selecciona,
 * donde el menú trae cortar, copiar, pegar y el corrector ortográfico.
 */
export const SELECTOR_PERMITIDO =
  'a[href], input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Lo mínimo que se necesita del objetivo del evento; así se prueba sin DOM. */
export type ObjetivoEvento = { closest?: (selector: string) => unknown } | null | undefined;

/**
 * `true` si el menú contextual debe mostrarse tal cual. Un objetivo que no sabe
 * responder `closest` (el propio `document`, por ejemplo) se trata como fondo de
 * la página: se bloquea.
 */
export function permiteMenuContextual(objetivo: ObjetivoEvento): boolean {
  if (!objetivo || typeof objetivo.closest !== "function") return false;
  return objetivo.closest(SELECTOR_PERMITIDO) != null;
}
