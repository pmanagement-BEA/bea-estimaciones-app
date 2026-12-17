-- Roles unificados y Gestión solo para coordinadores (dic 2026, decisión de Héctor 17-dic):
--   1. Colaborador y Líder son un solo rol: "colaborador". Todos los colaboradores crean proyectos y ven Proyecciones.
--   2. Por omisión, todos ven Operación y Tiempo (Estimaciones, Proyecciones, LEED v5, Track, Checador) + Ayuda.
--      Gestión (Dashboard, Indicadores, Directorio) solo coordinadores. Indicadores sigue además al permiso
--      directorio.ve_desempeno (es la excepción de esa sección, como antes).
--   3. Nadie pierde lo que ve hoy por accidente: antes de cambiar la regla, quien no es coordinador y hoy ve
--      Dashboard o Directorio queda con una excepción (acceso_secciones) que lo conserva (Melina, Jorge Garza).
-- Requiere antes: migration_2026_12_permisos_secciones.sql. Se puede correr más de una vez.

-- 3. Conservar el acceso actual (antes de cambiar la regla)
insert into acceso_secciones (email, seccion, ve, por)
select d.email, s, true, 'migración roles 17-dic'
  from directorio d cross join unnest(array['dashboard', 'directorio']) s
 where d.activo and coalesce(d.rol_app, '') <> 'coordinador'
   and public.ve_seccion_de(d.email, s)
on conflict (email, seccion) do nothing;

-- 2. Nueva regla por omisión
create or replace function public.acceso_por_omision(p_email text, p_seccion text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_seccion in ('proyectos', 'proyecciones', 'leed-v5', 'track', 'checador', 'ayuda', 'manual') then true
    when d.email is null then false
    when p_seccion in ('dashboard', 'directorio') then d.rol_app = 'coordinador'
    when p_seccion = 'indicadores' then d.rol_app = 'coordinador' or coalesce(d.ve_desempeno, false)
    when p_seccion = 'reporte-cx' then d.area = 'Commissioning' or d.rol_app = 'coordinador'
    else false
  end
  from (select 1) x left join directorio d on d.email = lower(p_email) and d.activo;
$$;
revoke all on function public.acceso_por_omision(text, text) from public, anon;

-- 1. Un solo rol: líder → colaborador (el trigger del directorio copia el rol al perfil)
update directorio set rol_app = 'colaborador' where rol_app = 'lider';
update profiles set role = 'colaborador' where role = 'lider';

-- Los colaboradores también crean proyectos (antes solo líderes y coordinadores)
drop policy if exists "projects: lider crea sus proyectos" on projects;
create policy "projects: lider crea sus proyectos"
  on projects for insert with check (
    user_id = auth.uid()
    and exists (select 1 from profiles where id = auth.uid() and role in ('colaborador', 'lider', 'coordinador'))
  );

-- Cuentas nuevas sin rol en el directorio: colaborador (antes nacían como líder)
do $$
declare def text := pg_get_functiondef('public.handle_new_user()'::regprocedure);
begin
  if position('''lider''' in def) > 0 then execute replace(def, '''lider''', '''colaborador'''); end if;
end $$;
