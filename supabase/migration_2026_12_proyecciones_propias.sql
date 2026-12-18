-- Proyecciones propias (dic 2026): cada quien cambia solo lo que proyectó; los demás (incluidos coordinadores) solo lo ven.
-- · directorio.hoja_proyecciones: la hoja del Excel "Proyecciones 2026" de cada persona (las proyecciones cargadas del
--   Excel tienen creado_por = 'Hoja KARLA (Excel)'), para saber de quién es cada una.
-- · public.es_mi_proyeccion(creado_por, project_id): la proyectó esta persona (correo u hoja), o quien la proyectó ya no
--   está activo / su hoja no tiene dueño y la persona maneja el proyecto (dueño, líder o coordinador) para que no quede huérfana.
-- · Políticas: ver igual que antes; crear solo a tu nombre en proyectos a los que tienes acceso; cambiar y quitar solo lo tuyo.
-- Se puede correr más de una vez. Requiere antes: migration_2026_11_proyecciones.sql y migration_2026_11_directorio.sql.

alter table directorio add column if not exists hoja_proyecciones text;

-- Precarga de hojas (solo si están vacías). ALE y UI no se asignan: no se identificó a la persona.
update directorio set hoja_proyecciones = 'ALBERTO'  where hoja_proyecciones is null and nombre ilike 'Alberto Dávila%';
update directorio set hoja_proyecciones = 'ANA'      where hoja_proyecciones is null and nombre ilike 'Ana María Valencia%';
update directorio set hoja_proyecciones = 'ARANZA'   where hoja_proyecciones is null and nombre ilike 'Aranza Ilescas%';
update directorio set hoja_proyecciones = 'BENJAMIN' where hoja_proyecciones is null and nombre ilike 'Benjamin Nieto%';
update directorio set hoja_proyecciones = 'CARLOS'   where hoja_proyecciones is null and nombre ilike 'Carlos Daniel de León%';
update directorio set hoja_proyecciones = 'ISABEL'   where hoja_proyecciones is null and nombre ilike 'Isabel Reyes%';
update directorio set hoja_proyecciones = 'KARLA'    where hoja_proyecciones is null and nombre ilike 'Karla Múgica%';
update directorio set hoja_proyecciones = 'MAJO'     where hoja_proyecciones is null and nombre ilike 'María José Sánchez%';
update directorio set hoja_proyecciones = 'RICARDO'  where hoja_proyecciones is null and nombre ilike 'Ricardo Garcia%';

create or replace function public.es_mi_proyeccion(p_creado text, p_project uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select
    lower(coalesce(p_creado, '')) = public.my_email()
    or exists (select 1 from directorio d
               where d.email = public.my_email() and d.hoja_proyecciones is not null
                 and p_creado = 'Hoja ' || d.hoja_proyecciones || ' (Excel)')
    or (public.can_manage_project(p_project) and not exists (
          select 1 from directorio d
          where d.activo and (d.email = lower(coalesce(p_creado, ''))
                or (d.hoja_proyecciones is not null and p_creado = 'Hoja ' || d.hoja_proyecciones || ' (Excel)'))))
$$;
revoke all on function public.es_mi_proyeccion(text, uuid) from public, anon;
grant execute on function public.es_mi_proyeccion(text, uuid) to authenticated;

drop policy if exists "proyecciones: equipo del proyecto" on proyecciones;
drop policy if exists "proyecciones: crea a su nombre quien tiene acceso" on proyecciones;
create policy "proyecciones: crea a su nombre quien tiene acceso" on proyecciones for insert
  with check (public.can_access_project(project_id) and creado_por = public.my_email());
drop policy if exists "proyecciones: cambia solo quien la proyectó" on proyecciones;
create policy "proyecciones: cambia solo quien la proyectó" on proyecciones for update
  using (public.es_mi_proyeccion(creado_por, project_id))
  with check (public.can_access_project(project_id) and public.es_mi_proyeccion(creado_por, project_id));
drop policy if exists "proyecciones: quita solo quien la proyectó" on proyecciones;
create policy "proyecciones: quita solo quien la proyectó" on proyecciones for delete
  using (public.es_mi_proyeccion(creado_por, project_id));
