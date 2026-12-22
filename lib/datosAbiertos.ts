// Lector de los archivos masivos de Datos Abiertos de ChileCompra
// (https://datos-abiertos.chilecompra.cl/). Publican un ZIP por mes con un solo
// CSV adentro: licitaciones en `lic-da` y órdenes de compra en `oc-da`.
//
// Por qué está escrito así:
// - Los archivos son grandes (233 MB de CSV al mes en licitaciones, unos 735 MB
//   en órdenes de compra), así que todo va en streaming y nunca se carga entero.
// - El CSV viene separado por `;` **con `;` dentro de las descripciones**, así que
//   partir por el separador desalinea las columnas. Hay que respetar las comillas.
// - El CSV está codificado en Latin-1, no en UTF-8.
// - El servidor ignora las peticiones `Range`: no se puede leer solo un pedazo.
// - Se entregan filas como `string[]` y no como objetos: son millones de filas y
//   un objeto de 110 claves por fila no se justifica. Para leer por nombre está
//   `indiceColumnas` + `campo`.
//
// Solo se usa en el servidor o en la ingesta.
import { Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";

export const BASE_DATOS_ABIERTOS =
  process.env.DA_BASE || "https://transparenciachc.blob.core.windows.net";

export type Fuente = "licitaciones" | "ordenes";

const CONTENEDOR: Record<Fuente, string> = {
  licitaciones: "lic-da",
  ordenes: "oc-da",
};

export class ErrorDatosAbiertos extends Error {}

/** `2026-1`, tal como lo nombra ChileCompra (mes sin cero a la izquierda). */
export function periodo(anio: number, mes: number): string {
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) {
    throw new ErrorDatosAbiertos(`Año fuera de rango: ${anio}`);
  }
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    throw new ErrorDatosAbiertos(`Mes fuera de rango: ${mes}`);
  }
  return `${anio}-${mes}`;
}

export function urlMensual(fuente: Fuente, anio: number, mes: number): string {
  return `${BASE_DATOS_ABIERTOS}/${CONTENEDOR[fuente]}/${periodo(anio, mes)}.zip`;
}

// ─── ZIP ───────────────────────────────────────────────────────────────────

const FIRMA_LOCAL = 0x04034b50;
const CABECERA_MINIMA = 30;

type Lector = AsyncIterator<Uint8Array>;

/** Lee del iterador hasta tener al menos `minimo` bytes acumulados. */
async function acumular(lector: Lector, inicial: Buffer, minimo: number): Promise<Buffer> {
  let buffer = inicial;
  while (buffer.length < minimo) {
    const { value, done } = await lector.next();
    if (done) throw new ErrorDatosAbiertos("El ZIP se cortó antes de la cabecera");
    buffer = Buffer.concat([buffer, Buffer.from(value)]);
  }
  return buffer;
}

/** Corta el flujo al llegar a `total` bytes, para no pasarle a zlib la cola del ZIP. */
async function* limitar(bytes: AsyncIterable<Uint8Array>, total: number): AsyncGenerator<Uint8Array> {
  let leidos = 0;
  for await (const trozo of bytes) {
    const restan = total - leidos;
    if (restan <= 0) return;
    if (trozo.length <= restan) {
      leidos += trozo.length;
      yield trozo;
    } else {
      yield trozo.subarray(0, restan);
      return;
    }
  }
}

/**
 * Descomprime el primer archivo de un ZIP. Estos ZIP traen uno solo, así que no
 * hace falta leer el directorio central, que además está al final del archivo y
 * obligaría a bajarlo entero antes de empezar.
 */
export async function* descomprimir(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  const lector = bytes[Symbol.asyncIterator]();
  let buffer = await acumular(lector, Buffer.alloc(0), CABECERA_MINIMA);
  if (buffer.readUInt32LE(0) !== FIRMA_LOCAL) {
    throw new ErrorDatosAbiertos("El archivo no parece un ZIP");
  }
  const metodo = buffer.readUInt16LE(8);
  const tamanoComprimido = buffer.readUInt32LE(18);
  const tamanoCrudo = buffer.readUInt32LE(22);
  const largoNombre = buffer.readUInt16LE(26);
  const largoExtra = buffer.readUInt16LE(28);
  const inicio = CABECERA_MINIMA + largoNombre + largoExtra;
  buffer = await acumular(lector, buffer, inicio);

  const cola = buffer.subarray(inicio);
  async function* resto(): AsyncGenerator<Uint8Array> {
    if (cola.length) yield cola;
    while (true) {
      const { value, done } = await lector.next();
      if (done) return;
      yield value;
    }
  }

  // Sin comprimir: el largo lo dice la cabecera, y hay que cortar ahí.
  if (metodo === 0) {
    if (tamanoCrudo === 0) return;
    yield* limitar(resto(), tamanoCrudo);
    return;
  }
  if (metodo !== 8) {
    throw new ErrorDatosAbiertos(`Método de compresión ${metodo} no soportado`);
  }

  // Si la cabecera trae el tamaño comprimido, se corta ahí para no pasarle a
  // zlib el directorio central. Si viene en cero (descriptor de datos), se le
  // pasa todo: el flujo deflate termina solo y lo que sigue se ignora.
  const entrada = tamanoComprimido > 0 ? limitar(resto(), tamanoComprimido) : resto();
  const inflador = createInflateRaw();
  Readable.from(entrada).pipe(inflador);
  for await (const trozo of inflador) yield trozo as Uint8Array;
}

// ─── CSV ───────────────────────────────────────────────────────────────────

const SEPARADOR = ";".charCodeAt(0);
const COMILLA = '"'.charCodeAt(0);
const SALTO = "\n".charCodeAt(0);
const RETORNO = "\r".charCodeAt(0);

type EstadoCsv = {
  campo: string;
  fila: string[];
  enComillas: boolean;
  comillaPendiente: boolean;
  hubo: boolean;
};

function estadoNuevo(): EstadoCsv {
  return { campo: "", fila: [], enComillas: false, comillaPendiente: false, hubo: false };
}

function cerrarCampo(estado: EstadoCsv): void {
  estado.fila.push(estado.campo);
  estado.campo = "";
  estado.hubo = true;
}

/**
 * Parser incremental: se le pasan trozos de texto y entrega filas completas.
 * Respeta comillas (`""` es una comilla literal) y acepta saltos de línea
 * dentro de un campo entre comillas, que es lo que pasa en las descripciones.
 */
function* trocear(texto: string, estado: EstadoCsv): Generator<string[]> {
  let i = 0;
  while (i < texto.length) {
    const c = texto.charCodeAt(i);

    if (estado.comillaPendiente) {
      estado.comillaPendiente = false;
      if (c === COMILLA) {
        estado.campo += '"';
        i++;
        continue;
      }
      estado.enComillas = false;
      // No se consume `c`: lo maneja el flujo normal de abajo.
    }

    if (estado.enComillas) {
      // Avanza de corrido hasta la próxima comilla, en vez de carácter a carácter.
      let j = i;
      while (j < texto.length && texto.charCodeAt(j) !== COMILLA) j++;
      if (j > i) estado.campo += texto.slice(i, j);
      if (j < texto.length) {
        estado.comillaPendiente = true;
        j++;
      }
      i = j;
      continue;
    }

    if (c === COMILLA && estado.campo === "") {
      estado.enComillas = true;
      i++;
      continue;
    }
    if (c === SEPARADOR) {
      cerrarCampo(estado);
      i++;
      continue;
    }
    if (c === SALTO) {
      // `\r\n`: el retorno quedó al final del campo, se saca aquí.
      if (estado.campo.charCodeAt(estado.campo.length - 1) === RETORNO) {
        estado.campo = estado.campo.slice(0, -1);
      }
      cerrarCampo(estado);
      const fila = estado.fila;
      estado.fila = [];
      estado.hubo = false;
      i++;
      yield fila;
      continue;
    }

    // Tramo sin nada especial: se copia de una vez.
    let j = i;
    while (j < texto.length) {
      const d = texto.charCodeAt(j);
      if (d === SEPARADOR || d === SALTO || d === COMILLA) break;
      j++;
    }
    estado.campo += texto.slice(i, j);
    i = j;
  }
}

/** Fila pendiente al terminar el archivo (sin salto de línea final). */
function ultimaFila(estado: EstadoCsv): string[] | null {
  if (!estado.hubo && estado.campo === "" && estado.fila.length === 0) return null;
  if (estado.campo.charCodeAt(estado.campo.length - 1) === RETORNO) {
    estado.campo = estado.campo.slice(0, -1);
  }
  cerrarCampo(estado);
  return estado.fila;
}

// ─── Lectura completa ──────────────────────────────────────────────────────

/**
 * Filas de un CSV comprimido. La primera es la de encabezados.
 * Convierte de Latin-1 a UTF-8 por el camino.
 */
export async function* filasComprimidas(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string[]> {
  const decodificador = new TextDecoder("latin1");
  const estado = estadoNuevo();
  for await (const trozo of descomprimir(bytes)) {
    yield* trocear(decodificador.decode(trozo, { stream: true }), estado);
  }
  const cola = decodificador.decode();
  if (cola) yield* trocear(cola, estado);
  const final = ultimaFila(estado);
  if (final) yield final;
}

export type Tabla = {
  columnas: string[];
  indice: Record<string, number>;
  filas: AsyncGenerator<string[]>;
};

export function indiceColumnas(columnas: string[]): Record<string, number> {
  const indice: Record<string, number> = {};
  // Si una columna se repite, manda la primera.
  columnas.forEach((nombre, i) => {
    const limpio = nombre.trim();
    if (!(limpio in indice)) indice[limpio] = i;
  });
  return indice;
}

/** Lee el encabezado y deja el resto de las filas listas para recorrer. */
export async function abrirTabla(bytes: AsyncIterable<Uint8Array>): Promise<Tabla> {
  const filas = filasComprimidas(bytes);
  const primera = await filas.next();
  if (primera.done) throw new ErrorDatosAbiertos("El CSV viene vacío");
  const columnas = primera.value.map((c) => c.trim());
  return { columnas, indice: indiceColumnas(columnas), filas };
}

/** Un campo por nombre de columna. Vacío o ausente devuelve `null`. */
export function campo(fila: string[], indice: Record<string, number>, columna: string): string | null {
  const i = indice[columna];
  if (i === undefined) return null;
  const v = fila[i];
  if (v === undefined) return null;
  const s = v.trim();
  return s === "" || s === "NA" ? null : s;
}

// Comprobado sobre 150.000 filas reales de los dos CSV: el separador decimal es
// siempre la coma y no aparece nunca un separador de miles. Pero una parte de los
// montos viene en notación científica con coma (`1,07e+08`), así que el punto
// tampoco se puede borrar a ciegas: si están los dos, el punto es de miles.
const CIENTIFICA = /[eE][+-]?\d+$/;

export function normalizarNumero(s: string): string {
  const tieneComa = s.includes(",");
  const tienePunto = s.includes(".");
  if (tieneComa && tienePunto) return s.replace(/\./g, "").replace(",", ".");
  if (tieneComa) return s.replace(",", ".");
  return s;
}

/** Número de los CSV: coma decimal, a veces en notación científica. */
export function numeroCampo(fila: string[], indice: Record<string, number>, columna: string): number | null {
  const s = campo(fila, indice, columna);
  if (s === null) return null;
  const n = Number(normalizarNumero(s));
  return Number.isFinite(n) ? n : null;
}

/**
 * Si el CSV trajo el valor en notación científica, la fuente lo redondeó a dos o
 * tres cifras significativas (`1,07e+08` por 107.000.000) y el monto exacto se
 * perdió en el origen. Pasa en cerca del 2 % de los precios unitarios y en un
 * tercio de los montos estimados, así que los agregados tienen que contarlo
 * aparte en vez de mezclarlo con los valores exactos.
 */
export function esAproximado(fila: string[], indice: Record<string, number>, columna: string): boolean {
  const s = campo(fila, indice, columna);
  return s !== null && CIENTIFICA.test(s);
}

/** `Si`/`No` de los CSV, como el `EsCompraAgil` de las órdenes de compra. */
export function siNo(fila: string[], indice: Record<string, number>, columna: string): boolean | null {
  const s = campo(fila, indice, columna)?.toLowerCase();
  if (s === undefined || s === null) return null;
  if (s === "si" || s === "sí" || s === "1" || s === "true") return true;
  if (s === "no" || s === "0" || s === "false") return false;
  return null;
}

// ─── Descarga ──────────────────────────────────────────────────────────────

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export type Descarga = {
  etag: string | null;
  modificado: string | null;
  bytes: AsyncIterable<Uint8Array>;
};

/**
 * Abre el ZIP de un mes sin guardarlo en disco. El `etag` sirve para saltarse
 * el mes que no cambió: ChileCompra regenera el archivo del mes en curso todos
 * los días.
 */
export async function descargarMes(
  fuente: Fuente,
  anio: number,
  mes: number,
  opciones: { fetch?: Fetch; init?: RequestInit } = {},
): Promise<Descarga> {
  const url = urlMensual(fuente, anio, mes);
  const f = opciones.fetch ?? fetch;
  const respuesta = await f(url, opciones.init);
  if (!respuesta.ok) {
    throw new ErrorDatosAbiertos(`${url} respondió ${respuesta.status}`);
  }
  if (!respuesta.body) throw new ErrorDatosAbiertos(`${url} respondió sin cuerpo`);
  return {
    etag: respuesta.headers.get("etag"),
    modificado: respuesta.headers.get("last-modified"),
    bytes: respuesta.body as unknown as AsyncIterable<Uint8Array>,
  };
}
