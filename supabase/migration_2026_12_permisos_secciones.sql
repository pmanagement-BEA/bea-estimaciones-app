-- Quién ve cada sección de la BEApp (dic 2026). Lo que una persona no ve, ni aparece en su menú ni lo puede abrir por liga.
-- Requiere antes: migration_2026_11_directorio.sql, migration_2026_11_checador.sql y migration_2026_11_desempeno.sql
-- Reglas por omisión (acordadas con Héctor, 15-dic-2026):
--   todos: Checador, Track, Help Desk, Manual y Estimaciones (los colaboradores y líderes, solo sus proyectos)
--   Proyecciones: líderes, coordinadores y Dirección/PMO
--   LEED v5: Consultoría, coordinadores y PMO
--   Dashboard: coordinadores, Dirección/PMO y solo lectura (Facturación)
--   Indicadores (y Cobranza, Comercial, Finanzas): quien tiene el permiso de indicadores (directorio.ve_desempeno), como hoy
--   Directorio: coordinadores y RH (administradores del checador)
--   Reporte Cx: Commissioning y coordinadores
-- Coordinadores y RH pueden prender o apagar cualquier sección a una persona (excepciones en acceso_secciones).
-- Se puede correr más de una vez. Solo aditiva.

create table if not exists acceso_secciones (
  email      text not null check (email = lower(email)),
  seccion    text not null,
  ve         boolean not null,
  por        text not null default '',
  en         timestamptz not null default now(),
  primary key (email, seccion)
);
alter table acceso_secciones enable row level security;
drop policy if exists "acceso_secciones: la propia, coordinadores y RH" on acceso_secciones;
create policy "acceso_secciones: la propia, coordinadores y RH" on acceso_secciones for select
  using (auth.uid() is not null and (email = public.my_email() or public.is_coordinador() or public.es_admin_checador()));
-- Sin políticas de escritura: solo fijar_acceso.

create or replace function public.secciones_bea()
returns text[] language sql immutable as $$
  select array['proyectos', 'proyecciones', 'leed-v5', 'track', 'checador', 'dashboard', 'indicadores', 'directorio', 'ayuda', 'reporte-cx', 'manual'];
$$;

-- Regla por omisión de una persona y una sección
create or replace function public.acceso_por_omision(p_email text, p_seccion text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_seccion in ('proyectos', 'track', 'checador', 'ayuda', 'manual') then true
    when d.email is null then false
    when p_seccion = 'proyecciones' then d.rol_app in ('lider', 'coordinador') or d.area = 'Dirección / PMO'
    when p_seccion = 'leed-v5' then d.area = 'Consultoría' or d.rol_app = 'coordinador' or d.puesto ilike '%PMO%'
    when p_seccion = 'dashboard' then d.rol_app in ('coordinador', 'lectura') or d.area = 'Dirección / PMO'
    when p_seccion = 'indicadores' then d.rol_app = 'coordinador' or coalesce(d.ve_desempeno, false)
    when p_seccion = 'directorio' then d.rol_app = 'coordinador' or coalesce(d.admin_checador, false)
    when p_seccion = 'reporte-cx' then d.area = 'Commissioning' or d.rol_app = 'coordinador'
    else false
  end
  from (select 1) x left join directorio d on d.email = lower(p_email) and d.activo;
$$;

-- ¿Esta persona ve la sección? (excepción si la hay; si no, la regla). Indicadores siempre sigue al permiso de datos.
create or replace function public.ve_seccion_de(p_email text, p_seccion text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_seccion = 'indicadores' then public.acceso_por_omision(p_email, 'indicadores')
              else coalesce((select ve from acceso_secciones where email = lower(p_email) and seccion = p_seccion),
                            public.acceso_por_omision(p_email, p_seccion)) end;
$$;

-- Las secciones que veo yo (para el menú, Inicio y las guardias de ruta)
create or replace function public.mis_secciones()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s), '{}') from unnest(public.secciones_bea()) s where public.ve_seccion_de(public.my_email(), s);
$$;

-- Tabla de accesos para coordinadores y RH: cada persona activa × sección, con la regla y la excepción
create or replace function public.matriz_accesos()
returns table (email text, nombre text, area text, seccion text, por_omision boolean, excepcion boolean, ve boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_coordinador() or public.es_admin_checador()) then raise exception 'Solo coordinadores y RH'; end if;
  return query
    select d.email, d.nombre, d.area, s,
           public.acceso_por_omision(d.email, s),
           (select a.ve from acceso_secciones a where a.email = d.email and a.seccion = s),
           public.ve_seccion_de(d.email, s)
      from directorio d cross join unnest(public.secciones_bea()) s
     where d.activo
     order by d.nombre, s;
end $$;

-- Prender o apagar una sección a una persona. p_ve null: regresa a la regla.
-- Indicadores no es una excepción: prende o apaga el permiso de indicadores (directorio.ve_desempeno), que también abre los datos.
create or replace function public.fijar_acceso(p_email text, p_seccion text, p_ve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare quien text := lower(trim(p_email));
begin
  if not (public.is_coordinador() or public.es_admin_checador()) then raise exception 'Solo coordinadores y RH cambian accesos'; end if;
  if not (p_seccion = any(public.secciones_bea())) then raise exception 'Sección desconocida'; end if;
  if p_seccion = 'indicadores' then
    update directorio set ve_desempeno = coalesce(p_ve, false) where email = quien;
    return;
  end if;
  if p_ve is null then
    delete from acceso_secciones where email = quien and seccion = p_seccion;
  else
    insert into acceso_secciones (email, seccion, ve, por) values (quien, p_seccion, p_ve, public.my_email())
    on conflict (email, seccion) do update set ve = excluded.ve, por = excluded.por, en = now();
  end if;
end $$;

revoke all on function public.acceso_por_omision(text, text) from public, anon;
revoke all on function public.ve_seccion_de(text, text) from public, anon;
grant execute on function public.ve_seccion_de(text, text) to authenticated;
revoke all on function public.mis_secciones() from public, anon;
grant execute on function public.mis_secciones() to authenticated;
revoke all on function public.matriz_accesos() from public, anon;
grant execute on function public.matriz_accesos() to authenticated;
revoke all on function public.fijar_acceso(text, text, boolean) from public, anon;
grant execute on function public.fijar_acceso(text, text, boolean) to authenticated;
