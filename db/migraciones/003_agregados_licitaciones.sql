-- Agregados de licitaciones desde Datos Abiertos (Fase 6, paso 3).
--
-- Se guardan agregados y NUNCA las filas crudas: un mes de licitaciones son
-- ~233 MB de CSV y el plan gratis de Supabase tiene 500 MB en total. El tamaño
-- de estas tablas depende de cuántos productos, organismos y proveedores hay,
-- no de cuántas filas se leyeron.
--
-- Cada mes se recalcula entero (se borra el mes y se vuelve a insertar, en una
-- transacción), así que reprocesar un archivo no duplica nada.

create table agregados_licitaciones (
  producto     text     not null,  -- CodigoProductoONU (UNSPSC)
  organismo    text     not null,  -- código del organismo comprador
  anio         smallint not null check (anio between 2000 and 2100),
  mes          smallint not null check (mes between 1 and 12),
  -- Ofertas con precio unitario (ganadoras y perdedoras).
  ofertas      integer  not null check (ofertas >= 0),
  proveedores  integer  not null check (proveedores >= 0),
  licitaciones integer  not null check (licitaciones >= 0),
  precio_mediana numeric not null,
  precio_p25     numeric not null,
  precio_p75     numeric not null,
  -- Cuántos de esos precios vienen en notación científica: la fuente los
  -- redondeó a 2-3 cifras, así que son aproximados.
  precios_aproximados integer not null default 0,
  -- Suma del presupuesto de las licitaciones distintas del grupo y suma de lo
  -- adjudicado en las líneas del grupo. El porcentaje se calcula al leer.
  presupuesto  numeric,
  adjudicado   numeric  not null default 0,
  primary key (producto, organismo, anio, mes)
);

create index agregados_licitaciones_mes_idx on agregados_licitaciones (anio, mes);
create index agregados_licitaciones_organismo_idx on agregados_licitaciones (organismo, anio desc, mes desc);

-- Win rate por proveedor y mes. Se suma entre meses al leer.
create table win_rate_proveedores (
  rut       text     not null,
  anio      smallint not null check (anio between 2000 and 2100),
  mes       smallint not null check (mes between 1 and 12),
  -- Licitaciones distintas en que ofertó, y en cuántas fue seleccionado.
  ofertadas integer  not null check (ofertadas >= 0),
  ganadas   integer  not null check (ganadas >= 0 and ganadas <= ofertadas),
  primary key (rut, anio, mes)
);

create index win_rate_proveedores_mes_idx on win_rate_proveedores (anio, mes);
