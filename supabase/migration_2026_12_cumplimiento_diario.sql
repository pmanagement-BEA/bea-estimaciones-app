-- Cumplimiento diario (dic 2026): por persona y día hábil, si cumplió el checador y Track.
--   Checador: 8 h checadas, con dos entradas (mañana y regreso de comida) y con su salida.
--   Track:    7 h 30 registradas (los 15 min antes y después de la comida no se registran),
--             de las cuales 15 min son de "Reporte diario".
-- Día hábil = lunes a viernes, sin festivo de ley (es_festivo), sin festivo del Calendario de BEA, ni 24 ni 31 de diciembre.
-- No cuentan: ausencia aprobada, Dirección General, personas inactivas, días antes de app_config 'cumplimiento_desde'.
-- La persona ve lo suyo; su jefe directo, lo de su equipo; RH (admin_checador), Desempeño y Reporte diario, a todos.
-- La app avisa en rojo a la persona y a su jefe el día hábil siguiente.
-- Requiere antes: migration_2026_12_solicitudes_horas.sql (app_config) y migration_2026_12_jefes_comprobantes.sql (jefe_email).
-- Se puede correr más de una vez.

insert into app_config (clave, valor, actualizado_por) values ('cumplimiento_desde', '2026-12-17', 'migración')
  on conflict (clave) do nothing;

create or replace function public.dia_habil_bea(d date) returns boolean
language sql stable security definer set search_path = public as $$
  select extract(isodow from d) < 6
     and not public.es_festivo(d)
     and to_char(d, 'MM-DD') not in ('12-24', '12-31')
     and not exists (select 1 from calendario_bea c where c.fecha = d and c.tipo = 'festivo');
$$;

/** Último día hábil antes de p_dia (por defecto, antes de hoy en Monterrey). */
create or replace function public.dia_habil_anterior(p_dia date default null) returns date
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_dia, (now() at time zone 'America/Monterrey')::date) - 1;
begin
  for i in 1..15 loop
    if public.dia_habil_bea(d) then return d; end if;
    d := d - 1;
  end loop;
  return d;
end $$;

create or replace function public.cumplimiento_dias(p_desde date, p_hasta date)
returns table (
  fecha date, email text, nombre text, area text, jefe_email text, ausencia boolean,
  checador_min integer, entradas integer, sin_salida boolean, track_min integer, reporte_min integer,
  falla_checador boolean, falla_track boolean, falla_reporte boolean
)
language sql stable security definer set search_path = public as $$
  with cfg as (
    select greatest(p_desde, coalesce((select valor::date from app_config where clave = 'cumplimiento_desde'), p_desde)) as desde,
           least(p_hasta, (now() at time zone 'America/Monterrey')::date - 1) as hasta
  ),
  dias as (
    select g::date as fecha from cfg, generate_series(cfg.desde, cfg.hasta, interval '1 day') g
    where public.dia_habil_bea(g::date)
  ),
  gente as (
    select lower(d.email) as email, d.nombre, d.area, lower(d.jefe_email) as jefe_email
    from directorio d
    where d.activo
      and coalesce(d.puesto, '') !~* '(direcci[oó]n general|director(a)? general|\mceo\M|\mdg\M)'
      and (lower(d.email) = public.my_email() or lower(d.jefe_email) = public.my_email()
           or public.es_admin_checador() or public.ve_desempeno() or public.ve_reporte_diario())
  ),
  base as (
    select x.fecha, g.*,
      exists (select 1 from ausencias a where lower(a.email) = g.email and a.estado = 'aprobada' and x.fecha between a.inicio and a.fin) as ausencia,
      coalesce((select sum(extract(epoch from (c.salida - c.entrada)) / 60) from checadas c
                where lower(c.email) = g.email and c.fecha = x.fecha and not c.borrada and c.salida is not null), 0)::int as checador_min,
      (select count(*) from checadas c where lower(c.email) = g.email and c.fecha = x.fecha and not c.borrada)::int as entradas,
      exists (select 1 from checadas c where lower(c.email) = g.email and c.fecha = x.fecha and not c.borrada and c.salida is null) as sin_salida,
      (coalesce((select sum(extract(epoch from (r.fin - r.inicio)) / 60) from track_registros r
                 where lower(r.email) = g.email and r.fin is not null and (r.inicio at time zone 'America/Monterrey')::date = x.fecha), 0)
       + coalesce((select sum(t.segundos) / 60.0 from track_toggl_entradas t
                 where lower(t.email) = g.email and (t.inicio at time zone 'America/Monterrey')::date = x.fecha), 0))::int as track_min,
      (coalesce((select sum(extract(epoch from (r.fin - r.inicio)) / 60) from track_registros r join track_actividades a on a.id = r.actividad_id
                 where lower(r.email) = g.email and r.fin is not null and (r.inicio at time zone 'America/Monterrey')::date = x.fecha and a.nombre ilike '%reporte diario%'), 0)
       + coalesce((select sum(t.segundos) / 60.0 from track_toggl_entradas t join track_actividades a on a.id = t.actividad_id
                 where lower(t.email) = g.email and (t.inicio at time zone 'America/Monterrey')::date = x.fecha and a.nombre ilike '%reporte diario%'), 0))::int as reporte_min
    from dias x cross join gente g
  )
  select fecha, email, nombre, area, jefe_email, ausencia, checador_min, entradas, sin_salida, track_min, reporte_min,
    not ausencia and (checador_min < 475 or entradas < 2 or sin_salida) as falla_checador,
    not ausencia and track_min < 445 as falla_track,
    not ausencia and reporte_min < 15 as falla_reporte
  from base
  order by fecha desc, nombre;
$$;

revoke all on function public.cumplimiento_dias(date, date) from public, anon;
grant execute on function public.cumplimiento_dias(date, date) to authenticated;
grant execute on function public.dia_habil_anterior(date) to authenticated;
grant execute on function public.dia_habil_bea(date) to authenticated;
