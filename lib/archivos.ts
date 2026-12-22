// Registro de los archivos mensuales de Datos Abiertos ya procesados, para
// saltarse el mes que no cambió (ver db/migraciones/002_archivos_procesados.sql).
import type { Fuente } from "./datosAbiertos.ts";
import type { Sql } from "./db.ts";

export type ArchivoProcesado = {
  fuente: Fuente;
  anio: number;
  mes: number;
  etag: string | null;
  filas: number;
  registros: number | null;
  procesadoEn: Date;
};

/** Lo que se guarda al terminar de procesar un mes. */
export type RegistroArchivo = {
  fuente: Fuente;
  anio: number;
  mes: number;
  etag?: string | null;
  filas: number;
  registros?: number | null;
};

type Fila = {
  fuente: Fuente;
  anio: number;
  mes: number;
  etag: string | null;
  filas: string | number;
  registros: string | number | null;
  procesado_en: Date;
};

// `bigint` llega como texto desde postgres.js, porque no cabe en un number sin
// perder precisión. Aquí sí cabe: son millones de filas, no trillones.
function aFila(f: Fila): ArchivoProcesado {
  return {
    fuente: f.fuente,
    anio: Number(f.anio),
    mes: Number(f.mes),
    etag: f.etag,
    filas: Number(f.filas),
    registros: f.registros === null ? null : Number(f.registros),
    procesadoEn: f.procesado_en,
  };
}

/**
 * Normaliza un ETag para poder compararlo: el mismo contenido puede venir como
 * `"abc"` o como `W/"abc"` (ETag débil) según el proxy que responda, y eso no es
 * un cambio del archivo.
 */
export function normalizarEtag(etag: string | null | undefined): string | null {
  if (!etag) return null;
  const limpio = etag.trim().replace(/^W\//i, "").replace(/^"|"$/g, "").trim();
  return limpio === "" ? null : limpio;
}

/**
 * `true` si hay que (re)procesar el mes. Es deliberadamente conservadora: ante
 * la duda procesa, porque saltarse un mes por error deja un hueco silencioso en
 * los agregados, mientras que procesarlo de más solo cuesta tiempo de CPU.
 *
 * - Sin registro previo: procesar.
 * - Sin ETag (en el registro o en la respuesta): procesar, no hay con qué comparar.
 * - ETag distinto: el archivo cambió, procesar.
 * - ETag igual: saltar.
 */
export function debeProcesar(anterior: ArchivoProcesado | null, etagNuevo: string | null | undefined): boolean {
  if (!anterior) return true;
  const previo = normalizarEtag(anterior.etag);
  const actual = normalizarEtag(etagNuevo);
  if (previo === null || actual === null) return true;
  return previo !== actual;
}

/** El registro de un mes, o `null` si nunca se procesó. */
export async function obtenerArchivo(sql: Sql, fuente: Fuente, anio: number, mes: number): Promise<ArchivoProcesado | null> {
  const filas = await sql<Fila[]>`
    select fuente, anio, mes, etag, filas, registros, procesado_en
    from archivos_procesados
    where fuente = ${fuente} and anio = ${anio} and mes = ${mes}
  `;
  return filas.length ? aFila(filas[0]) : null;
}

/**
 * Deja constancia de un mes procesado. Se llama al TERMINAR: si la corrida se
 * cae antes, no hay fila y el mes se vuelve a procesar entero.
 */
export async function registrarArchivo(sql: Sql, r: RegistroArchivo): Promise<ArchivoProcesado> {
  const filas = await sql<Fila[]>`
    insert into archivos_procesados (fuente, anio, mes, etag, filas, registros)
    values (${r.fuente}, ${r.anio}, ${r.mes}, ${normalizarEtag(r.etag)}, ${r.filas}, ${r.registros ?? null})
    on conflict (fuente, anio, mes) do update set
      etag = excluded.etag,
      filas = excluded.filas,
      registros = excluded.registros,
      procesado_en = now()
    returning fuente, anio, mes, etag, filas, registros, procesado_en
  `;
  return aFila(filas[0]);
}

/** Los meses ya procesados de una fuente, del más nuevo al más viejo. */
export async function mesesProcesados(sql: Sql, fuente: Fuente): Promise<ArchivoProcesado[]> {
  const filas = await sql<Fila[]>`
    select fuente, anio, mes, etag, filas, registros, procesado_en
    from archivos_procesados
    where fuente = ${fuente}
    order by anio desc, mes desc
  `;
  return filas.map(aFila);
}

/**
 * Decide si bajar y recorrer un mes, consultando primero el registro. Entrega
 * también el registro anterior, para poder informar qué se saltó y por qué.
 */
export async function revisarMes(
  sql: Sql,
  fuente: Fuente,
  anio: number,
  mes: number,
  etagNuevo: string | null | undefined,
): Promise<{ procesar: boolean; anterior: ArchivoProcesado | null }> {
  const anterior = await obtenerArchivo(sql, fuente, anio, mes);
  return { procesar: debeProcesar(anterior, etagNuevo), anterior };
}
