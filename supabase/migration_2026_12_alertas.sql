-- Alertas de la campana (dic 2026): lo que el navegador no puede contar solo.
--   conceptos_cerca_tope(): conceptos de proyectos activos entre el 80% y el 100% de su tope, de los proyectos
--     que coordino (coordinador del proyecto o coordinador general).
--   tickets_sin_respuesta(): tickets abiertos hace más de 24 h sin respuesta de nadie más que quien lo pidió;
--     lo ven quienes atienden Help Desk y, como escalamiento, Dirección y Desempeño.
-- Requiere antes: migration_2026_12_track_topes.sql y migration_2026_12_helpdesk.sql.
-- Se puede correr más de una vez.

create or replace function public.conceptos_cerca_tope()
returns table (project_id uuid, proyecto text, concepto text, usadas numeric, tope numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, c.key || ' ' || coalesce(c.description, ''),
         round(coalesce(t.previas_hh, 0) + public.horas_track_concepto(c.id), 1),
         round(public.tope_concepto(c.id), 1)
  from concepts c
  join disciplines d on d.id = c.discipline_id
  join projects p on p.id = d.project_id
  left join concepto_topes t on t.concept_id = c.id
  where p.status = 'Activo'
    and public.es_coordinador_de(p.id)
    and public.tope_concepto(c.id) > 0
    and coalesce(t.previas_hh, 0) + public.horas_track_concepto(c.id) >= 0.8 * public.tope_concepto(c.id)
    and coalesce(t.previas_hh, 0) + public.horas_track_concepto(c.id) < public.tope_concepto(c.id)
  order by p.name, c.key;
$$;

create or replace function public.tickets_sin_respuesta()
returns integer language sql stable security definer set search_path = public as $$
  select case when public.ve_desempeno() or public.es_direccion_general()
                or exists (select 1 from directorio where email = public.my_email() and activo and cardinality(coalesce(atiende_helpdesk, '{}')) > 0)
    then (select count(*)::int from tickets t
          where t.estado = 'abierto' and t.creado_en < now() - interval '24 hours'
            and not exists (select 1 from ticket_mensajes m where m.ticket_id = t.id and m.autor <> t.creado_por))
    else 0 end;
$$;

revoke all on function public.conceptos_cerca_tope() from public, anon;
revoke all on function public.tickets_sin_respuesta() from public, anon;
grant execute on function public.conceptos_cerca_tope() to authenticated;
grant execute on function public.tickets_sin_respuesta() to authenticated;
