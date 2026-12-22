// Script de contenido: detecta el código en la URL o en el texto de la página y
// pinta un panel dentro de un shadow DOM. No usa innerHTML: todo el texto que
// viene del servidor entra por textContent.
(() => {
  // Mismo criterio que PATRON_CODIGO de lib/ficha.ts, pero para buscar dentro de un texto.
  const BUSCAR = /\b\d{1,7}-\d{1,5}-[A-Za-z]{1,3}\d{2}\b/;
  let actual = null;
  let anfitrion = null;

  function detectar() {
    const enUrl = BUSCAR.exec(decodeURIComponent(location.href));
    if (enUrl) return enUrl[0].toUpperCase();
    const enTexto = BUSCAR.exec((document.body && document.body.innerText || "").slice(0, 20000));
    return enTexto ? enTexto[0].toUpperCase() : null;
  }

  function quitar() {
    if (anfitrion) anfitrion.remove();
    anfitrion = null;
  }

  function el(tag, texto, clase) {
    const e = document.createElement(tag);
    if (texto !== undefined && texto !== null) e.textContent = texto;
    if (clase) e.className = clase;
    return e;
  }

  function monto(p) {
    if (p.montoTotal === null) return "No informado";
    return p.moneda === "CLP" ? "$ " + p.montoTotal.toLocaleString("es-CL") : p.montoTotal.toLocaleString("es-CL") + " " + p.moneda;
  }

  function pintar(p) {
    quitar();
    anfitrion = document.createElement("div");
    const raiz = anfitrion.attachShadow({ mode: "closed" });
    const estilo = document.createElement("style");
    estilo.textContent =
      ".caja{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:300px;max-height:60vh;overflow:auto;" +
      "background:#fff;color:#111;border:1px solid #888;border-radius:8px;padding:12px;font:13px/1.4 system-ui,sans-serif;" +
      "box-shadow:0 4px 16px rgba(0,0,0,.25)}h2{font-size:14px;margin:0 0 6px}p{margin:2px 0}.n{color:#555}" +
      "a{color:#0b57d0}button{float:right;border:0;background:none;cursor:pointer;font-size:16px}li{margin:2px 0}";
    const caja = el("div", null, "caja");
    const cerrar = el("button", "×");
    cerrar.setAttribute("aria-label", "Cerrar panel");
    cerrar.addEventListener("click", quitar);
    caja.append(cerrar, el("h2", p.nombre || p.codigo));
    caja.append(el("p", [p.codigo, p.estado, p.organismo].filter(Boolean).join(" · "), "n"));
    caja.append(el("p", "Monto estimado: " + monto(p)));
    if (p.cierre) caja.append(el("p", "Cierre: " + new Date(p.cierre).toLocaleString("es-CL", { timeZone: "America/Santiago" })));
    if (p.items.length) {
      const lista = el("ul");
      for (const i of p.items) {
        lista.append(el("li", [i.producto, i.cantidad !== null ? i.cantidad + " " + (i.unidad || "") : null, i.adjudicadoA ? "→ " + i.adjudicadoA : null].filter(Boolean).join(" · ")));
      }
      caja.append(lista);
    }
    // Precios ofertados en licitaciones: un grupo por producto, siempre con su n.
    if (Array.isArray(p.precios) && p.precios.length) {
      caja.append(el("p", "Precio ofertado en licitaciones", "n"));
      const lista = el("ul");
      for (const r of p.precios) {
        const pesos = (v) => "$ " + Number(v).toLocaleString("es-CL");
        lista.append(el("li", r.producto + ": mediana " + pesos(r.mediana) + " (" + pesos(r.p25) + " a " + pesos(r.p75) + "), " + r.ofertas + " ofertas, " + r.mes + (r.mismoOrganismo ? "" : ", otro organismo")));
      }
      caja.append(lista);
    }
    // Solo enlaces a nuestro propio sitio.
    if (typeof p.url === "string" && p.url.startsWith("https://www.mercadoeficiente.cl/")) {
      const a = el("a", "Ver ficha completa");
      a.href = p.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      caja.append(a);
    }
    raiz.append(estilo, caja);
    document.documentElement.append(anfitrion);
  }

  function revisar() {
    const codigo = detectar();
    if (codigo === actual) return;
    actual = codigo;
    quitar();
    if (!codigo) return;
    chrome.runtime.sendMessage({ codigo }, (panel) => {
      if (chrome.runtime.lastError || !panel || panel.codigo !== codigo || codigo !== actual) return; // inválido: no pinta nada
      pintar(panel);
    });
  }

  revisar();
  setInterval(revisar, 1500); // el portal navega sin recargar
})();
