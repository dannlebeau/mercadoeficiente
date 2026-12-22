// Carga histórica desde Datos Abiertos (Fase 6, paso 5 del PLAN).
//
// Recorre los meses hacia atrás desde el actual y se detiene cuando se acaba el
// tiempo, para retomar en la corrida siguiente. No guarda ningún estado propio:
// el avance ya vive en `archivos_procesados` (lo escribe cada procesador al
// terminar su mes) y un mes cuyo `ETag` no cambió se salta sin leer su cuerpo.
// Por eso dos corridas parciales dejan lo mismo que una completa.
//
// Solo se usa en la ingesta (GitHub Actions); nunca escribe los archivos a disco.
import { revisarMes } from "./archivos.ts";
import type { Sql } from "./db.ts";
import { abrirTabla, descargarMes, type Fuente, type Tabla } from "./datosAbiertos.ts";

export type Mes = { anio: number; mes: number };

/**
 * Agrega un mes y lo anota en `archivos_procesados` (como `procesarMes` de
 * `agregadosLicitaciones.ts`). Entrega lo leído para el informe.
 */
export type Procesador = (
  tabla: Tabla,
  anio: number,
  mes: number,
  etag: string | null,
) => Promise<{ filas: number; registros: number }>;

export type OpcionesCarga = {
  sql: Sql;
  procesadores: Partial<Record<Fuente, Procesador>>;
  /** Mes desde el que se empieza a retroceder (normalmente el actual). */
  hoy: Mes;
  /** Último mes (el más viejo) que se carga. */
  desde: Mes;
  /** Tiempo máximo en ms. No se corta un mes a la mitad: se mira antes de abrir cada uno. */
  limiteMs: number;
  ahora?: () => number;
  descargar?: typeof descargarMes;
  abrir?: typeof abrirTabla;
  log?: (mensaje: string) => void;
};

type Referencia = { fuente: Fuente; anio: number; mes: number };

export type ResumenCarga = {
  procesados: (Referencia & { filas: number; registros: number })[];
  saltados: Referencia[];
  /** Meses que el servidor no publica (404), p. ej. el mes en curso a primera hora. */
  ausentes: Referencia[];
  errores: (Referencia & { mensaje: string })[];
  /** `true` si recorrió todos los meses hasta `desde`; `false` si cortó por tiempo. */
  completa: boolean;
  /** El primer mes que quedó sin mirar al cortar por tiempo. */
  pendiente: Mes | null;
};

/** El mes anterior, cruzando el año. */
export function mesAnterior({ anio, mes }: Mes): Mes {
  return mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
}

/** Lee `2022-1` (o `2022-01`). */
export function leerMes(texto: string): Mes {
  const m = /^(\d{4})-(\d{1,2})$/.exec(texto.trim());
  const anio = m ? Number(m[1]) : NaN;
  const mes = m ? Number(m[2]) : NaN;
  if (!m || anio < 2000 || anio > 2100 || mes < 1 || mes > 12) {
    throw new Error(`Mes inválido: "${texto}" (se espera AAAA-M, p. ej. 2022-1)`);
  }
  return { anio, mes };
}

/** El mismo error del lector cuando el servidor responde 404 (el mes no existe). */
function esAusente(error: unknown): boolean {
  return error instanceof Error && / respondió 404$/.test(error.message);
}

const antes = (a: Mes, b: Mes) => a.anio < b.anio || (a.anio === b.anio && a.mes < b.mes);

export async function cargarHistorico(o: OpcionesCarga): Promise<ResumenCarga> {
  const ahora = o.ahora ?? Date.now;
  const descargar = o.descargar ?? descargarMes;
  const abrir = o.abrir ?? abrirTabla;
  const log = o.log ?? (() => {});
  const inicio = ahora();
  const resumen: ResumenCarga = { procesados: [], saltados: [], ausentes: [], errores: [], completa: true, pendiente: null };
  const fuentes = (Object.keys(o.procesadores) as Fuente[]).filter((f) => o.procesadores[f]);

  for (let m = o.hoy; !antes(m, o.desde); m = mesAnterior(m)) {
    if (ahora() - inicio >= o.limiteMs) {
      resumen.completa = false;
      resumen.pendiente = m;
      log(`Se acabó el tiempo: queda pendiente desde ${m.anio}-${m.mes} hacia atrás.`);
      break;
    }
    for (const fuente of fuentes) {
      const ref = { fuente, anio: m.anio, mes: m.mes };
      const etiqueta = `${fuente} ${m.anio}-${m.mes}`;
      try {
        const d = await descargar(fuente, m.anio, m.mes);
        const { procesar } = await revisarMes(o.sql, fuente, m.anio, m.mes, d.etag);
        if (!procesar) {
          // Sin leer el cuerpo: cierra la respuesta para no bajar el archivo.
          await d.bytes[Symbol.asyncIterator]().return?.();
          resumen.saltados.push(ref);
          log(`${etiqueta}: sin cambios, se salta.`);
          continue;
        }
        const tabla = await abrir(d.bytes);
        const r = await o.procesadores[fuente]!(tabla, m.anio, m.mes, d.etag);
        resumen.procesados.push({ ...ref, ...r });
        log(`${etiqueta}: ${r.filas} filas, ${r.registros} registros.`);
      } catch (error) {
        if (esAusente(error)) {
          resumen.ausentes.push(ref);
          log(`${etiqueta}: no publicado (404).`);
        } else {
          // Nunca se imprime la URL ni nada más que el mensaje; sigue con el resto.
          const mensaje = error instanceof Error ? error.message : String(error);
          resumen.errores.push({ ...ref, mensaje });
          log(`${etiqueta}: error: ${mensaje}`);
        }
      }
    }
  }
  return resumen;
}
