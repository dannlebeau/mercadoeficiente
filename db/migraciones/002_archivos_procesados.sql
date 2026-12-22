-- Qué archivo mensual de Datos Abiertos ya se procesó.
--
-- Para qué: los archivos son grandes (un mes de órdenes de compra son 66 MB
-- comprimidos y 515 MB de CSV) y la carga histórica recorre decenas de meses.
-- Sin este registro, cada corrida volvería a bajar y a recorrer todo. Con él se
-- salta el mes cuyo ETag no cambió (ver lib/archivos.ts).
--
-- El mes en curso se regenera a diario en el origen, así que su ETag cambia y
-- se vuelve a procesar solo: eso es lo que se quiere.
--
-- La fila se escribe al TERMINAR de procesar el mes. Si una corrida se cae a la
-- mitad, no queda registro y el mes se vuelve a procesar entero, que es lo
-- correcto: los agregados se recalculan y no se duplican.
create table archivos_procesados (
  fuente       text     not null check (fuente in ('licitaciones', 'ordenes')),
  anio         smallint not null check (anio between 2000 and 2100),
  mes          smallint not null check (mes between 1 and 12),
  -- Puede venir vacío: el origen no garantiza el ETag. Sin él se reprocesa.
  etag         text,
  -- Líneas del CSV (una por línea de producto y, en licitaciones, por oferta).
  filas        bigint   not null default 0,
  -- Licitaciones u órdenes distintas dentro de esas filas.
  registros    bigint,
  procesado_en timestamptz not null default now(),
  primary key (fuente, anio, mes)
);

-- Para recorrer los meses de una fuente del más nuevo al más viejo (la carga
-- histórica va hacia atrás y retoma donde quedó).
create index archivos_procesados_orden_idx on archivos_procesados (fuente, anio desc, mes desc);
