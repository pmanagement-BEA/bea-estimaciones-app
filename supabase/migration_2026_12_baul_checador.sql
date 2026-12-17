-- Baúl del Checador (dic 2026): conservación para auditoría laboral.
--   LFT art. 804 fr. III: conservar los controles de asistencia durante el último año de la relación laboral y un año
--   después de que termine (art. 805: si no se exhiben, se presume cierto lo que diga el trabajador).
--   LFT art. 132 fr. XXXIV (reforma, desde el 1-ene-2027): registro electrónico de inicio y fin de jornada, que se
--   entrega a la autoridad cuando lo requiera.
-- 1. Candado: checadas, correcciones, ediciones, ausencias y personas del directorio ya no se pueden BORRAR (las bajas
--    se marcan inactivas). checadas_eventos ya era inmutable. Para un borrado legítimo desde el SQL Editor:
--    set local bea.permitir_borrado = 'si'; dentro de la misma transacción.
-- 2. verificar_cadena_checador(email): recalcula el sello encadenado de cada evento y dice si la cadena está íntegra.
-- 3. baul_checador(desde, hasta): por persona (activos y bajas) cuántos días y eventos hay, primer/último registro y
--    si su cadena está íntegra. Solo RH (admin del checador) y Dirección General.
-- 4. baul_descargas: bitácora de cada expediente descargado (quién, cuándo, qué periodo, cuántas personas).
-- Requiere antes: migration_2026_12_checador_lft.sql. Se puede correr más de una vez.

create or replace function public.no_borrar_conservacion()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('bea.permitir_borrado', true), '') = 'si' then return old; end if;
  raise exception 'No se puede borrar: % se conserva por ley (LFT art. 804). Las bajas se marcan inactivas.', tg_table_name;
end $$;

do $$
declare t text;
begin
  foreach t in array array['checadas', 'checadas_ediciones', 'checadas_correcciones', 'ausencias', 'directorio'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists no_borrar_%1$s on public.%1$I', t);
      execute format('create trigger no_borrar_%1$s before delete on public.%1$I for each row execute function public.no_borrar_conservacion()', t);
    end if;
  end loop;
end $$;

create or replace function public.puede_ver_baul() returns boolean
language sql stable security definer set search_path = public as $$
  select public.es_admin_checador() or public.es_direccion_general();
$$;
grant execute on function public.puede_ver_baul() to authenticated;

create or replace function public.verificar_cadena_checador(p_email text)
returns table (eventos integer, rotos integer, primer_roto bigint)
language plpgsql stable security definer set search_path = public, extensions as $$
declare r record; previo text := ''; n int := 0; malos int := 0; primero bigint := null; calc text;
begin
  if not public.puede_ver_baul() and lower(p_email) <> public.my_email() then raise exception 'Solo RH y Dirección General'; end if;
  for r in select * from checadas_eventos where email = lower(p_email) order by id loop
    n := n + 1;
    calc := encode(extensions.digest(concat_ws('|', previo, r.email, r.momento, r.tipo, r.origen, r.fecha,
              r.checada_id, r.detalle::text, r.lat, r.lon, r.registrado_por, r.registrado_en), 'sha256'), 'hex');
    if r.hash_anterior <> previo or r.hash <> calc then
      malos := malos + 1; primero := coalesce(primero, r.id);
    end if;
    previo := r.hash;
  end loop;
  return query select n, malos, primero;
end $$;
revoke all on function public.verificar_cadena_checador(text) from public, anon;
grant execute on function public.verificar_cadena_checador(text) to authenticated;

create or replace function public.baul_checador(p_desde date, p_hasta date)
returns table (email text, nombre text, area text, activo boolean, dias integer, eventos integer,
               primer_registro date, ultimo_registro date, cadena_integra boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.puede_ver_baul() then raise exception 'Solo RH y Dirección General'; end if;
  return query
    select d.email, d.nombre, d.area, d.activo,
           (select count(distinct c.fecha)::int from checadas c where c.email = d.email and c.fecha between p_desde and p_hasta and not c.borrada),
           (select count(*)::int from checadas_eventos e where e.email = d.email and e.fecha between p_desde and p_hasta),
           (select min(c.fecha) from checadas c where c.email = d.email),
           (select max(c.fecha) from checadas c where c.email = d.email),
           (select v.rotos = 0 from public.verificar_cadena_checador(d.email) v)
      from directorio d
     where d.activo or exists (select 1 from checadas c where c.email = d.email)
     order by d.activo desc, d.nombre;
end $$;
revoke all on function public.baul_checador(date, date) from public, anon;
grant execute on function public.baul_checador(date, date) to authenticated;

create table if not exists baul_descargas (
  id        bigint generated always as identity primary key,
  desde     date not null,
  hasta     date not null,
  personas  integer not null,
  archivo   text not null default '',
  huella    text not null default '',
  motivo    text not null default '',
  por       text not null default public.my_email(),
  en        timestamptz not null default now()
);
alter table baul_descargas enable row level security;
drop policy if exists "baul_descargas: RH y Dirección" on baul_descargas;
create policy "baul_descargas: RH y Dirección" on baul_descargas for select using (public.puede_ver_baul());
drop policy if exists "baul_descargas: registra quien descarga" on baul_descargas;
create policy "baul_descargas: registra quien descarga" on baul_descargas for insert with check (public.puede_ver_baul() and por = public.my_email());
