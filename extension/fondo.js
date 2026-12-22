// Service worker: es el único que habla con mercadoeficiente.cl. El script de
// contenido le pasa el código y recibe el resumen; así la página de Mercado
// Público nunca hace la consulta ni ve nada más que el código.
const API = "https://www.mercadoeficiente.cl/api/panel/";
const PATRON_CODIGO = /^\d{1,7}-\d{1,5}-[A-Za-z0-9]{2,8}$/;

chrome.runtime.onMessage.addListener((mensaje, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id || !mensaje || typeof mensaje.codigo !== "string") return false;
  const codigo = mensaje.codigo.toUpperCase();
  if (!PATRON_CODIGO.test(codigo)) {
    responder(null);
    return false;
  }
  fetch(API + encodeURIComponent(codigo), { credentials: "omit" })
    .then((r) => (r.ok ? r.json() : null))
    .then(responder, () => responder(null));
  return true; // respuesta asíncrona
});
