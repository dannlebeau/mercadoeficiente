// Carga histórica de Datos Abiertos (la lanza .github/workflows/carga-historica.yml).
// Uso: DATABASE_URL=... npm run carga-historica
// Variables opcionales: HISTORICO_DESDE (2022-1), HISTORICO_LIMITE_MIN (300).
// No necesita el ticket de Mercado Público: los archivos son públicos.
import { procesarMes } from "../lib/agregadosLicitaciones.ts";
import { procesarMesOrdenes } from "../lib/agregadosOrdenes.ts";
import { cargarHistorico, leerMes, type Procesador } from "../lib/cargaHistorica.ts";
import { cerrarDb, db } from "../lib/db.ts";
import { esPrincipal } from "./cli.ts";
import { migrar } from "./migrar.ts";

if (esPrincipal(import.meta.url)) {
  try {
    const sql = db();
    await migrar(sql);
    const ahora = new Date();
    const licitaciones: Procesador = async (tabla, anio, mes, etag) => {
      const r = await procesarMes(sql, tabla, anio, mes, etag);
      return { filas: r.filas, registros: r.licitaciones };
    };
    const ordenes: Procesador = async (tabla, anio, mes, etag) => {
      const r = await procesarMesOrdenes(sql, tabla, anio, mes, etag);
      return { filas: r.filas, registros: r.ordenes };
    };
    const resumen = await cargarHistorico({
      sql,
      procesadores: { licitaciones, ordenes },
      hoy: { anio: ahora.getUTCFullYear(), mes: ahora.getUTCMonth() + 1 },
      desde: leerMes(process.env.HISTORICO_DESDE ?? "2022-1"),
      limiteMs: Number(process.env.HISTORICO_LIMITE_MIN ?? 300) * 60_000,
      log: console.log,
    });
    console.log(
      JSON.stringify({
        procesados: resumen.procesados.length,
        saltados: resumen.saltados.length,
        ausentes: resumen.ausentes.length,
        errores: resumen.errores.length,
        completa: resumen.completa,
        pendiente: resumen.pendiente,
      }),
    );
    // Un mes con error deja el workflow en rojo; el resto de los meses sí se cargó.
    if (resumen.errores.length > 0) process.exitCode = 1;
  } catch (error) {
    console.error("Carga histórica fallida:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await cerrarDb();
  }
}
