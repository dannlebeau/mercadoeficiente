-- Agregados de órdenes de compra de Compra Agil desde Datos Abiertos (Fase 6, paso 4).
--
-- Igual que en la migracion 003: se guardan agregados y NUNCA las filas
-- crudas (un mes de ordenes de compra son ~735 MB de CSV). Solo entran las
-- lineas con EsCompraAgil = Si. Cada mes se recalcula entero (se borra el mes
-- y se vuelve a insertar, en una transaccion), asi que reprocesar no duplica.

create table agregados_ordenes (
  producto     text     not null,  -- codigoProductoONU (UNSPSC)
  organismo    text     not null,  -- codigo del organismo comprador
  anio         smallint not null check (anio between 2000 and 2100),
  mes          smallint not null check (mes between 1 and 12),
  lineas       integer  not null check (lineas >= 0),
  ordenes      integer  not null check (ordenes >= 0),
  proveedores  integer  not null check (proveedores >= 0),
  -- Precio neto unitario pagado (precioNeto) de las lineas del grupo.
  precio_mediana numeric not null,
  precio_p25     numeric not null,
  precio_p75     numeric not null,
  -- Cuantos de esos precios vienen en notacion cientifica: la fuente los
  -- redondeo a 2-3 cifras, asi que son aproximados.
  precios_aproximados integer not null default 0,
  -- Suma de totalLineaNeto de las lineas del grupo.
  total_neto   numeric  not null default 0,
  primary key (producto, organismo, anio, mes)
);

create index agregados_ordenes_mes_idx on agregados_ordenes (anio, mes);
create index agregados_ordenes_organismo_idx on agregados_ordenes (organismo, anio desc, mes desc);

-- Dias entre FechaEnvio y FechaAceptacion de cada orden, por organismo y mes:
-- un indicador de cuanto tarda el proveedor en aceptar lo que el organismo envia.
-- No es el plazo de pago (ese dato no esta en el CSV de ordenes).
create table dias_ordenes (
  organismo   text     not null,
  anio        smallint not null check (anio between 2000 and 2100),
  mes         smallint not null check (mes between 1 and 12),
  ordenes     integer  not null check (ordenes >= 0),  -- ordenes con ambas fechas validas
  dias_mediana numeric not null,
  dias_p75     numeric not null,
  primary key (organismo, anio, mes)
);

create index dias_ordenes_mes_idx on dias_ordenes (anio, mes);
