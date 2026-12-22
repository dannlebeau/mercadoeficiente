import Link from "next/link";
import type { Resultado } from "@/lib/busqueda";
import { formatearFechaChile } from "@/lib/fechas";
import { formatearMonto } from "@/lib/montos";

/** Lista de licitaciones; se usa en el buscador y en las páginas de directorio. */
export function ListaLicitaciones({ filas, mostrarOrganismo = true }: { filas: Resultado[]; mostrarOrganismo?: boolean }) {
  return (
    <ul className="lista-resultados">
      {filas.map((l) => (
        <li key={l.codigo} className="resultado">
          <h3>
            <Link href={`/licitacion/${encodeURIComponent(l.codigo)}`}>{l.nombre}</Link>
          </h3>
          <p className="meta">
            {/* data-estado lo usa el CSS para colorear la etiqueta según la etapa. */}
            <span className="etiqueta" data-estado={l.estado ?? ""}>{l.estado ?? "Sin estado"}</span>
            <code>{l.codigo}</code>
            {mostrarOrganismo && l.organismo_nombre && <span>{l.organismo_nombre}</span>}
            {l.region && <span>{l.region}</span>}
            <span>
              Monto:{" "}
              <span className="dato-fuerte">
                {formatearMonto(l.monto_estimado === null ? null : Number(l.monto_estimado), l.moneda ?? "CLP")}
              </span>
            </span>
            <span>
              Cierre: <span className="dato-fuerte">{formatearFechaChile(l.fecha_cierre)}</span>
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}
