-- Proyecciones: editar también por área (dic 2026).
-- Además de quien la proyectó, puede cambiar o quitar una proyección quien tiene el área de ese concepto en el equipo
-- del proyecto (Cx → Commissioning, ME → Modelación, Consultor → Consultoría) y el líder o dueño del proyecto (todas).
-- Un coordinador que no está en el equipo solo ve (salvo las proyecciones sin dueño activo, como antes).
-- Se puede correr más de una vez. Requiere antes: migration_2026_12_proyecciones_propias.sql.

create or replace function public.es_mi_proyeccion(p_creado text, p_project uuid, p_area text)
returns boolean language sql security definer stable set search_path = public as $$
  select
    public.es_mi_proyeccion(p_creado, p_project)
    or exists (select 1 from projects p where p.id = p_project and p.user_id = auth.uid())
    or exists (select 1 from project_members m
               where m.project_id = p_project and m.email = public.my_email()
                 and (m.rol in ('lider', 'coordinador')
                      or (m.rol = 'cx' and p_area = 'Commissioning')
                      or (m.rol = 'me' and p_area = 'Modelación')
                      or (m.rol = 'consultor' and p_area = 'Consultoría')))
$$;
revoke all on function public.es_mi_proyeccion(text, uuid, text) from public, anon;
grant execute on function public.es_mi_proyeccion(text, uuid, text) to authenticated;

drop policy if exists "proyecciones: cambia solo quien la proyectó" on proyecciones;
drop policy if exists "proyecciones: cambia quien la proyectó o el de su área" on proyecciones;
create policy "proyecciones: cambia quien la proyectó o el de su área" on proyecciones for update
  using (public.es_mi_proyeccion(creado_por, project_id, area))
  with check (public.can_access_project(project_id) and public.es_mi_proyeccion(creado_por, project_id, area));
drop policy if exists "proyecciones: quita solo quien la proyectó" on proyecciones;
drop policy if exists "proyecciones: quita quien la proyectó o el de su área" on proyecciones;
create policy "proyecciones: quita quien la proyectó o el de su área" on proyecciones for delete
  using (public.es_mi_proyeccion(creado_por, project_id, area));
