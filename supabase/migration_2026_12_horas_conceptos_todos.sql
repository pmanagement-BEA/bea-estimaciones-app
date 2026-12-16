-- Horas contra tope de todos los conceptos (dic 2026), para la pestaña "Horas por concepto" de Indicadores.
-- Requiere antes: migration_2026_12_track_topes.sql y migration_2026_11_desempeno.sql
-- Solo quien ve Indicadores (ve_desempeno). Una sola consulta: suma las horas de Track por concepto de una vez.
-- Se puede correr más de una vez.

create or replace function public.horas_conceptos_todos()
returns table (project_id uuid, proyecto text, estado text, moneda text, disciplina text, area text, concept_id uuid, clave text,
               descripcion text, previas numeric, track numeric, tope numeric, tope_auto numeric, tope_manual numeric, extra numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_desempeno() then raise exception 'Sin permiso'; end if;
  return query
    select p.id, p.name, p.status, p.currency, d.name, d.area, c.id, c.key, c.description,
           coalesce(t.previas_hh, 0), round(coalesce(r.h, 0), 2),
           case when coalesce(t.tope_manual, t.tope_auto) is null then null else coalesce(t.tope_manual, t.tope_auto) + t.extra_hh end,
           t.tope_auto, t.tope_manual, coalesce(t.extra_hh, 0)
      from concepto_topes t
      join concepts c on c.id = t.concept_id
      join disciplines d on d.id = c.discipline_id
      join projects p on p.id = t.project_id
      left join (select concepto_id, sum(extract(epoch from (coalesce(fin, now()) - inicio)) / 3600)::numeric h
                   from track_registros where concepto_id is not null group by concepto_id) r on r.concepto_id = c.id
     order by p.name, d.sort_order, c.sort_order;
end $$;
revoke all on function public.horas_conceptos_todos() from public, anon;
grant execute on function public.horas_conceptos_todos() to authenticated;
