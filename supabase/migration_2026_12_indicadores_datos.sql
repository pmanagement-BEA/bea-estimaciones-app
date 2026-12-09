-- Datos para indicadores reales (dic 2026). TODO es aditivo: columnas nuevas con default y tablas nuevas.
-- No cambia ni borra nada de lo existente. Correr DESPUÉS de migration_2026_12_indicadores_mes.sql.
-- Se puede correr más de una vez.
--
-- 1. Contrato del proyecto: fecha de firma, monto contratado (opcional), días de crédito y motivo de pausa.
-- 2. Factura y cobro de cada estimación: fecha y folio de factura, fecha de cobro.
-- 3. Pipeline comercial: oportunidades y seguimientos.
-- 4. Costo mensual por persona y egresos del mes (solo Dirección / Finanzas: public.ve_costos()).

-- ── 1. Contrato ─────────────────────────────────────────────────────────────
alter table projects add column if not exists fecha_firma    date;
alter table projects add column if not exists monto_contrato numeric(14,2);   -- si es null se usa el importe con descuento
alter table projects add column if not exists dias_credito   integer not null default 30 check (dias_credito between 0 and 365);
alter table projects add column if not exists motivo_pausa   text not null default '';

-- ── 2. Factura y cobro por estimación ───────────────────────────────────────
alter table estimations add column if not exists fecha_factura date;
alter table estimations add column if not exists folio_factura text not null default '';
alter table estimations add column if not exists fecha_cobro   date;

-- Quién ve costos y egresos: Dirección General (por puesto) o quien tenga directorio.ve_costos
alter table directorio add column if not exists ve_costos boolean not null default false;

create or replace function public.ve_costos()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from directorio
                 where email = public.my_email() and activo
                   and (ve_costos or puesto ~* '(\mceo\M|direcci[oó]n general|director(a)? general)'));
$$;

-- Marcar factura/cobro: quienes ven Desempeño (coordinación, administración, PMO, Dirección).
-- Solo pueden tocar estas tres columnas; lo demás de la estimación sigue con sus reglas de siempre.
create or replace function public.marcar_factura_cobro(p_estimacion uuid, p_fecha_factura date, p_folio text, p_fecha_cobro date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ve_desempeno() then raise exception 'Sin permiso para marcar facturas'; end if;
  if p_fecha_cobro is not null and p_fecha_factura is null then raise exception 'Primero captura la fecha de factura'; end if;
  update estimations
     set fecha_factura = p_fecha_factura,
         folio_factura = coalesce(p_folio, ''),
         fecha_cobro   = p_fecha_cobro
   where id = p_estimacion and status = 'Enviada';
  if not found then raise exception 'La estimación no existe o no está Enviada'; end if;
end $$;
grant execute on function public.marcar_factura_cobro(uuid, date, text, date) to authenticated;

-- ── 3. Pipeline comercial ───────────────────────────────────────────────────
create table if not exists oportunidades (
  id              uuid primary key default gen_random_uuid(),
  clave           text not null default '',                 -- p. ej. 261102 (como en el reporte comercial)
  nombre          text not null,
  cliente         text not null default '',
  linea           text not null default 'LEED',             -- LEED, EDGE, NOM 008, NOM 020, WELL, Servicios complementarios…
  monto           numeric(14,2) not null default 0,
  moneda          text not null default 'MXN' check (moneda in ('MXN','USD')),
  etapa           text not null default 'Prospecto'
                    check (etapa in ('Prospecto','PTE enviada','Presentada / licitación','En firma','Ganada','Perdida','Cancelada')),
  probabilidad    integer check (probabilidad between 0 and 100), -- si es null se usa la de la etapa
  responsable     text not null default '',                 -- correo
  fecha_creada    date not null default current_date,
  fecha_envio     date,                                     -- cuándo se mandó la propuesta
  fecha_cierre    date,                                     -- ganada / perdida / cancelada
  motivo_perdida  text not null default '',
  project_id      uuid references projects(id) on delete set null,
  notas           text not null default '',
  creado_por      text not null default public.my_email(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists oportunidades_etapa on oportunidades (etapa);

create table if not exists oportunidad_seguimientos (
  id             bigint generated always as identity primary key,
  oportunidad_id uuid not null references oportunidades(id) on delete cascade,
  fecha          date not null default current_date,
  canal          text not null default 'Correo' check (canal in ('Correo','Llamada','WhatsApp','Reunión','Otro')),
  nota           text not null default '',
  email          text not null default public.my_email(),
  created_at     timestamptz not null default now()
);
create index if not exists oportunidad_seguimientos_op on oportunidad_seguimientos (oportunidad_id, fecha);

alter table oportunidades enable row level security;
alter table oportunidad_seguimientos enable row level security;
drop policy if exists "oportunidades: equipo" on oportunidades;
create policy "oportunidades: equipo" on oportunidades for all using (public.ve_desempeno()) with check (public.ve_desempeno());
drop policy if exists "seguimientos: equipo" on oportunidad_seguimientos;
create policy "seguimientos: equipo" on oportunidad_seguimientos for all using (public.ve_desempeno()) with check (public.ve_desempeno());

create or replace function public.oportunidades_sello()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  -- Al cerrar (ganada/perdida/cancelada) se guarda la fecha si no la pusieron
  if new.etapa in ('Ganada','Perdida','Cancelada') and new.fecha_cierre is null then new.fecha_cierre := current_date; end if;
  if new.etapa not in ('Ganada','Perdida','Cancelada') then new.fecha_cierre := null; end if;
  return new;
end $$;
drop trigger if exists oportunidades_sello on oportunidades;
create trigger oportunidades_sello before insert or update on oportunidades for each row execute function public.oportunidades_sello();

-- ── 4. Costos y egresos (solo public.ve_costos()) ───────────────────────────
-- Costo mensual cargado (sueldo + prestaciones + cargas) de cada persona, vigente desde un mes.
create table if not exists costos_personal (
  email          text not null check (email = lower(email)),
  desde          text not null check (desde ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  costo_mensual  numeric(12,2) not null check (costo_mensual >= 0),
  actualizado_por text not null default public.my_email(),
  updated_at     timestamptz not null default now(),
  primary key (email, desde)
);
-- Egresos del mes por categoría (de contabilidad: se capturan o se importan de un CSV)
create table if not exists egresos_mes (
  id         bigint generated always as identity primary key,
  mes        text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  categoria  text not null default 'General',
  monto      numeric(14,2) not null default 0,
  fijo       boolean not null default true,          -- fijo (renta, nómina…) o variable
  nota       text not null default '',
  creado_por text not null default public.my_email(),
  created_at timestamptz not null default now()
);
create index if not exists egresos_mes_mes on egresos_mes (mes);

alter table costos_personal enable row level security;
alter table egresos_mes enable row level security;
drop policy if exists "costos: dirección" on costos_personal;
create policy "costos: dirección" on costos_personal for all using (public.ve_costos()) with check (public.ve_costos());
drop policy if exists "egresos: dirección" on egresos_mes;
create policy "egresos: dirección" on egresos_mes for all using (public.ve_costos()) with check (public.ve_costos());

-- Totales de egresos sin detalle para quien ve Indicadores (sin ver categorías ni costos por persona)
create or replace function public.egresos_totales(p_desde text, p_hasta text)
returns table (mes text, total numeric, fijos numeric) language sql security definer stable set search_path = public as $$
  select e.mes, sum(e.monto), sum(e.monto) filter (where e.fijo)
    from egresos_mes e
   where public.ve_desempeno() and e.mes between p_desde and p_hasta
   group by e.mes order by e.mes;
$$;
grant execute on function public.egresos_totales(text, text) to authenticated;

-- Permiso de costos (Finanzas) para Patricia Rivera, además de Dirección General (aplicado 9-dic-2026)
update directorio set ve_costos = true where email = 'privera@bioconstruccion.com.mx';
