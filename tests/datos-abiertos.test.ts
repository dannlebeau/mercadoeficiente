import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import {
  abrirTabla,
  campo,
  descargarMes,
  ErrorDatosAbiertos,
  esAproximado,
  filasComprimidas,
  indiceColumnas,
  normalizarNumero,
  numeroCampo,
  periodo,
  siNo,
  urlMensual,
} from "../lib/datosAbiertos.ts";

// ─── Ayudas ────────────────────────────────────────────────────────────────

type OpcionesZip = {
  /** 8 = deflate (lo que usa ChileCompra), 0 = sin comprimir. */
  metodo?: 0 | 8;
  /** Deja los tamaños en cero, como cuando el ZIP trae descriptor de datos. */
  tamanosEnCero?: boolean;
  /** Agrega el directorio central al final, que es lo que viene después del CSV. */
  conCola?: boolean;
};

/**
 * ZIP de un solo archivo, armado a mano. El CRC va en cero a propósito: el
 * lector no lo valida, porque validarlo obligaría a tener el archivo completo.
 */
function zipMinimo(nombre: string, contenido: Buffer, opciones: OpcionesZip = {}): Buffer {
  const { metodo = 8, tamanosEnCero = false, conCola = false } = opciones;
  const datos = metodo === 8 ? deflateRawSync(contenido) : contenido;
  const bytesNombre = Buffer.from(nombre, "latin1");

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(tamanosEnCero ? 0x08 : 0, 6);
  local.writeUInt16LE(metodo, 8);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(tamanosEnCero ? 0 : datos.length, 18);
  local.writeUInt32LE(tamanosEnCero ? 0 : contenido.length, 22);
  local.writeUInt16LE(bytesNombre.length, 26);
  local.writeUInt16LE(0, 28);

  const partes = [local, bytesNombre, datos];
  if (!conCola) return Buffer.concat(partes);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(metodo, 10);
  central.writeUInt32LE(datos.length, 20);
  central.writeUInt32LE(contenido.length, 24);
  central.writeUInt16LE(bytesNombre.length, 28);
  const inicioCentral = local.length + bytesNombre.length + datos.length;

  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(1, 8);
  fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length + bytesNombre.length, 12);
  fin.writeUInt32LE(inicioCentral, 16);

  return Buffer.concat([...partes, central, bytesNombre, fin]);
}

/** El CSV de ChileCompra viene en Latin-1, no en UTF-8. */
const zipCsv = (csv: string, opciones?: OpcionesZip) =>
  zipMinimo("datos.csv", Buffer.from(csv, "latin1"), opciones);

async function* enTrozos(bytes: Buffer, tamano: number): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += tamano) yield bytes.subarray(i, i + tamano);
}

async function leerTodo(bytes: Buffer, tamanoTrozo = 64 * 1024): Promise<string[][]> {
  const filas: string[][] = [];
  for await (const fila of filasComprimidas(enTrozos(bytes, tamanoTrozo))) filas.push(fila);
  return filas;
}

// ─── URLs ──────────────────────────────────────────────────────────────────

test("la URL del mes usa el contenedor y el mes sin cero a la izquierda", () => {
  const base = "https://transparenciachc.blob.core.windows.net";
  assert.equal(urlMensual("licitaciones", 2026, 1), `${base}/lic-da/2026-1.zip`);
  assert.equal(urlMensual("ordenes", 2026, 12), `${base}/oc-da/2026-12.zip`);
  assert.equal(periodo(2025, 7), "2025-7");
});

test("un mes o un año fuera de rango no construye URL", () => {
  assert.throws(() => urlMensual("ordenes", 2026, 13), ErrorDatosAbiertos);
  assert.throws(() => urlMensual("ordenes", 2026, 0), ErrorDatosAbiertos);
  assert.throws(() => urlMensual("ordenes", 1999, 1), ErrorDatosAbiertos);
});

// ─── CSV ───────────────────────────────────────────────────────────────────

test("el punto y coma dentro de comillas no desalinea las columnas", async () => {
  // Es el caso real: las descripciones traen `;`, y partir por el separador
  // corría las columnas y dejaba códigos de licitación en EsCompraAgil.
  const csv = '"Codigo";"Descripcion";"EsCompraAgil"\n"1-2-LE26";"Aseo; retiro de basura; jardines";"Si"\n';
  const filas = await leerTodo(zipCsv(csv));
  assert.deepEqual(filas[0], ["Codigo", "Descripcion", "EsCompraAgil"]);
  assert.deepEqual(filas[1], ["1-2-LE26", "Aseo; retiro de basura; jardines", "Si"]);
});

test("el CSV viene en Latin-1 y las tildes y la eñe salen bien", async () => {
  const csv = '"Organismo";"Region"\n"Municipalidad de Ñuñoa";"Región Metropolitana"\n';
  const filas = await leerTodo(zipCsv(csv));
  assert.deepEqual(filas[1], ["Municipalidad de Ñuñoa", "Región Metropolitana"]);
});

test("dos comillas seguidas son una comilla literal", async () => {
  const csv = '"Nombre"\n"Servicio ""integral"" de aseo"\n';
  const filas = await leerTodo(zipCsv(csv));
  assert.deepEqual(filas[1], ['Servicio "integral" de aseo']);
});

test("un salto de línea dentro de comillas no corta la fila", async () => {
  const csv = '"Codigo";"Descripcion"\n"1-2-LE26";"Primera línea\nsegunda línea"\n"3-4-LE26";"Simple"\n';
  const filas = await leerTodo(zipCsv(csv));
  assert.equal(filas.length, 3);
  assert.deepEqual(filas[1], ["1-2-LE26", "Primera línea\nsegunda línea"]);
  assert.deepEqual(filas[2], ["3-4-LE26", "Simple"]);
});

test("acepta CRLF y la última fila sin salto final", async () => {
  const csv = '"A";"B"\r\n"1";"2"\r\n"3";"4"';
  const filas = await leerTodo(zipCsv(csv));
  assert.deepEqual(filas, [
    ["A", "B"],
    ["1", "2"],
    ["3", "4"],
  ]);
});

test("campos vacíos y sin comillas se respetan", async () => {
  const csv = "A;B;C\n1;;3\n";
  const filas = await leerTodo(zipCsv(csv));
  assert.deepEqual(filas[1], ["1", "", "3"]);
});

test("el resultado no depende del tamaño de los trozos", async () => {
  // Lo que importa de verdad: el parser es incremental, así que un corte en
  // medio de un campo entre comillas o de un `\r\n` no puede cambiar nada.
  const csv = '"A";"B";"C"\r\n"x; y";"dice ""hola""";"línea\npartida"\r\n"1";"2";"3"\r\n';
  const zip = zipCsv(csv);
  const esperado = await leerTodo(zip);
  for (const tamano of [1, 2, 3, 7, 13, 64]) {
    assert.deepEqual(await leerTodo(zip, tamano), esperado, `falló con trozos de ${tamano}`);
  }
  assert.deepEqual(esperado[1], ["x; y", 'dice "hola"', "línea\npartida"]);
});

// ─── ZIP ───────────────────────────────────────────────────────────────────

test("lee el ZIP aunque la cabecera no traiga los tamaños y venga el directorio central", async () => {
  // Así vienen los ZIP generados al vuelo: tamaños en cero y, después del
  // archivo, el directorio central, que no debe confundir al descompresor.
  const csv = '"A";"B"\n"1";"2"\n';
  const filas = await leerTodo(zipCsv(csv, { tamanosEnCero: true, conCola: true }));
  assert.deepEqual(filas, [
    ["A", "B"],
    ["1", "2"],
  ]);
});

test("lee también un ZIP sin comprimir", async () => {
  const csv = '"A";"B"\n"1";"2"\n';
  const filas = await leerTodo(zipCsv(csv, { metodo: 0, conCola: true }));
  assert.deepEqual(filas[1], ["1", "2"]);
});

test("un archivo que no es ZIP falla con un error claro", async () => {
  await assert.rejects(
    () => leerTodo(Buffer.from("esto no es un zip, es una página de error")),
    (e: unknown) => e instanceof ErrorDatosAbiertos && /no parece un ZIP/.test((e as Error).message),
  );
});

// ─── Tabla y campos ────────────────────────────────────────────────────────

test("abrirTabla separa el encabezado y arma el índice de columnas", async () => {
  const csv = '"Codigo";"EsCompraAgil";"precioNeto"\n"1-2-PC26";"Si";"21176"\n"3-4-PC26";"No";"1234,50"\n';
  const tabla = await abrirTabla(enTrozos(zipCsv(csv), 8));
  assert.deepEqual(tabla.columnas, ["Codigo", "EsCompraAgil", "precioNeto"]);
  assert.equal(tabla.indice["precioNeto"], 2);

  const filas: string[][] = [];
  for await (const fila of tabla.filas) filas.push(fila);
  assert.equal(filas.length, 2);
  assert.equal(campo(filas[0], tabla.indice, "Codigo"), "1-2-PC26");
  assert.equal(siNo(filas[0], tabla.indice, "EsCompraAgil"), true);
  assert.equal(siNo(filas[1], tabla.indice, "EsCompraAgil"), false);
  assert.equal(numeroCampo(filas[0], tabla.indice, "precioNeto"), 21176);
  assert.equal(numeroCampo(filas[1], tabla.indice, "precioNeto"), 1234.5);
});

test("un CSV vacío falla en vez de entregar una tabla rota", async () => {
  await assert.rejects(
    () => abrirTabla(enTrozos(zipCsv(""), 8)),
    (e: unknown) => e instanceof ErrorDatosAbiertos,
  );
});

test("los números siguen el formato real de los CSV: coma decimal y notación científica", () => {
  // Formatos vistos en 150.000 filas reales: entero, coma decimal y científica
  // con coma. Separador de miles no aparece nunca, pero se tolera por si acaso.
  assert.equal(normalizarNumero("21176"), "21176");
  assert.equal(normalizarNumero("1234,50"), "1234.50");
  assert.equal(normalizarNumero("1,07e+08"), "1.07e+08");
  assert.equal(normalizarNumero("7e+05"), "7e+05");
  assert.equal(normalizarNumero("1.234.567,89"), "1234567.89");

  const indice = indiceColumnas(["a", "b", "c", "d", "e"]);
  const fila = ["21176", "1234,50", "1,07e+08", "7e+05", "590,4"];
  assert.equal(numeroCampo(fila, indice, "a"), 21176);
  assert.equal(numeroCampo(fila, indice, "b"), 1234.5);
  assert.equal(numeroCampo(fila, indice, "c"), 107000000);
  assert.equal(numeroCampo(fila, indice, "d"), 700000);
  assert.equal(numeroCampo(fila, indice, "e"), 590.4);
});

test("un monto en notación científica queda marcado como aproximado", () => {
  // La fuente redondea esos valores a dos o tres cifras significativas, así que
  // el agregado tiene que poder separarlos de los exactos.
  const indice = indiceColumnas(["exacto", "aproximado", "vacio"]);
  const fila = ["107000000", "1,07e+08", ""];
  assert.equal(esAproximado(fila, indice, "exacto"), false);
  assert.equal(esAproximado(fila, indice, "aproximado"), true);
  assert.equal(esAproximado(fila, indice, "vacio"), false);
  // El valor numérico es el mismo; lo que cambia es cuánta confianza merece.
  assert.equal(numeroCampo(fila, indice, "exacto"), numeroCampo(fila, indice, "aproximado"));
});

test("NA y vacío son null; una columna que no existe también", () => {
  const indice = indiceColumnas(["A", "B", "C"]);
  const fila = ["NA", "  ", "7"];
  assert.equal(campo(fila, indice, "A"), null);
  assert.equal(campo(fila, indice, "B"), null);
  assert.equal(campo(fila, indice, "C"), "7");
  assert.equal(campo(fila, indice, "NoExiste"), null);
  assert.equal(numeroCampo(fila, indice, "A"), null);
  assert.equal(siNo(fila, indice, "A"), null);
});

test("si una columna se repite, manda la primera", () => {
  // El CSV de licitaciones trae DescripcionCriteriosRequisitosSociales dos veces.
  const indice = indiceColumnas(["Dato", "Dato.1", "Dato"]);
  assert.equal(indice["Dato"], 0);
  assert.equal(indice["Dato.1"], 1);
});

// ─── Descarga ──────────────────────────────────────────────────────────────

test("descargarMes entrega el ETag y no se traga un error HTTP", async () => {
  const zip = zipCsv('"A"\n"1"\n');
  const falso = async (url: string) => {
    assert.match(url, /\/oc-da\/2026-12\.zip$/);
    return new Response(new Blob([new Uint8Array(zip)]).stream(), {
      status: 200,
      headers: { etag: "0x8DEA51B224A5FE1", "last-modified": "Mon, 21 Dec 2026 11:49:02 GMT" },
    });
  };
  const descarga = await descargarMes("ordenes", 2026, 12, { fetch: falso });
  assert.equal(descarga.etag, "0x8DEA51B224A5FE1");
  assert.equal(descarga.modificado, "Mon, 21 Dec 2026 11:49:02 GMT");

  const filas: string[][] = [];
  for await (const fila of filasComprimidas(descarga.bytes)) filas.push(fila);
  assert.deepEqual(filas, [["A"], ["1"]]);

  const caido = async () => new Response("no está", { status: 404 });
  await assert.rejects(
    () => descargarMes("ordenes", 2026, 12, { fetch: caido }),
    (e: unknown) => e instanceof ErrorDatosAbiertos && /404/.test((e as Error).message),
  );
});
