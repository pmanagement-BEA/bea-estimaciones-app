-- Tope de horas por concepto y candado en Track (dic 2026).
-- Requiere antes: migration_2026_11_track.sql, migration_2026_11_directorio.sql y migration_2026_11_indicadores.sql
-- Cada concepto del contrato tiene un tope de horas:
--   automático = presupuesto H-H del área (RC-OP-43) repartido según el monto del concepto (lo calcula la app al abrir
--   la estimación y lo guarda aquí junto con las horas históricas de Toggl ligadas al concepto);
--   el coordinador lo puede ajustar a mano y liberar horas extra con motivo.
-- Cuando las horas del concepto (Toggl histórico + Track) llegan al tope, Track ya no deja registrar más a ese concepto
-- hasta que un coordinador lo libere. A los coordinadores no les aplica el candado.
-- Se puede correr más de una vez. Solo aditiva.

create table if not exists concepto_topes (
  concept_id        uuid primary key references concepts(id) on delete cascade,
  project_id        uuid not null references projects(id) on delete cascade,
  tope_auto         numeric(10,2),                 -- H-H del RC-OP-43 repartidas por monto (lo calcula la app)
  tope_manual       numeric(10,2),                 -- si el coordinador lo ajusta, manda este
  previas_hh        numeric(10,2) not null default 0, -- horas de Toggl ligadas al concepto (antes de Track)
  extra_hh          numeric(10,2) not null default 0, -- horas liberadas por el coordinador
  motivo            text not null default '',      -- del último ajuste o liberación
  calculado_en      timestamptz,
  actualizado_por   text not null default '',
  actualizado_en    timestamptz not null default now()
);
create index if not exists concepto_topes_project on concepto_topes(project_id);
alter table concepto_topes enable row level security;
drop policy if exists "concepto_topes: todos los ven" on concepto_topes;
create policy "concepto_topes: todos los ven" on concepto_topes for select using (public.puede_ver_proyectos());
-- Sin políticas de escritura: solo las funciones.

-- Historial de ajustes y liberaciones (quién, cuánto y por qué)
create table if not exists concepto_topes_historial (
  id          bigint generated always as identity primary key,
  concept_id  uuid not null,
  project_id  uuid not null,
  accion      text not null check (accion in ('ajuste', 'liberacion')),
  antes       numeric(10,2),
  despues     numeric(10,2),
  horas       numeric(10,2),
  motivo      text not null default '',
  hecho_por   text not null default '',
  hecho_en    timestamptz not null default now()
);
create index if not exists concepto_topes_historial_concepto on concepto_topes_historial(concept_id, hecho_en desc);
alter table concepto_topes_historial enable row level security;
drop policy if exists "concepto_topes_historial: todos los ven" on concepto_topes_historial;
create policy "concepto_topes_historial: todos los ven" on concepto_topes_historial for select using (public.puede_ver_proyectos());

-- ¿Es coordinador de este proyecto? (coordinador de la app o coordinador asignado al proyecto)
create or replace function public.es_coordinador_de(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_coordinador()
      or exists (select 1 from project_members m where m.project_id = p_project and m.rol = 'coordinador' and lower(m.email) = public.my_email());
$$;

-- Tope vigente de un concepto (manual o automático, más lo liberado). null: sin tope.
create or replace function public.tope_concepto(p_concept uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select case when coalesce(tope_manual, tope_auto) is null then null else coalesce(tope_manual, tope_auto) + extra_hh end
    from concepto_topes where concept_id = p_concept;
$$;

-- Horas registradas en Track a un concepto (lo que corre cuenta hasta ahora), sin un registro (al editarlo)
create or replace function public.horas_track_concepto(p_concept uuid, p_sin bigint default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(extract(epoch from (coalesce(fin, now()) - inicio)) / 3600), 0)::numeric
    from track_registros where concepto_id = p_concept and (p_sin is null or id <> p_sin);
$$;

-- Horas por concepto de un proyecto: Track, Toggl previo, tope y lo que queda (para la estimación y Track)
create or replace function public.horas_por_concepto(p_project uuid)
returns table (concept_id uuid, horas_track numeric, previas numeric, tope numeric, tope_auto numeric, tope_manual numeric, extra numeric, restantes numeric, topado boolean)
language sql stable security definer set search_path = public as $$
  select c.id,
         round(public.horas_track_concepto(c.id), 2),
         coalesce(t.previas_hh, 0),
         public.tope_concepto(c.id),
         t.tope_auto, t.tope_manual, coalesce(t.extra_hh, 0),
         round(public.tope_concepto(c.id) - coalesce(t.previas_hh, 0) - public.horas_track_concepto(c.id), 2),
         public.tope_concepto(c.id) is not null and public.tope_concepto(c.id) > 0
           and coalesce(t.previas_hh, 0) + public.horas_track_concepto(c.id) >= public.tope_concepto(c.id)
    from concepts c
    join disciplines d on d.id = c.discipline_id
    left join concepto_topes t on t.concept_id = c.id
   where d.project_id = p_project and public.puede_ver_proyectos();
$$;

-- La app guarda el tope automático y las horas previas de Toggl (quien puede ver el proyecto; no toca lo manual)
create or replace function public.guardar_topes_auto(p_project uuid, p_filas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; f jsonb;
begin
  if not public.puede_ver_proyectos() then raise exception 'Inicia sesión'; end if;
  for f in select x from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) x loop
    continue when not exists (select 1 from concepts c join disciplines d on d.id = c.discipline_id
                               where c.id = (f->>'concept_id')::uuid and d.project_id = p_project);
    insert into concepto_topes (concept_id, project_id, tope_auto, previas_hh, calculado_en, actualizado_por)
    values ((f->>'concept_id')::uuid, p_project, nullif(f->>'tope_auto', '')::numeric, coalesce(nullif(f->>'previas_hh', '')::numeric, 0), now(), public.my_email())
    on conflict (concept_id) do update
      set tope_auto = excluded.tope_auto, previas_hh = excluded.previas_hh, calculado_en = now()
      where concepto_topes.tope_auto is distinct from excluded.tope_auto or concepto_topes.previas_hh is distinct from excluded.previas_hh;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Ajustar el tope a mano (coordinador). p_tope null: regresa al automático.
create or replace function public.ajustar_tope(p_concept uuid, p_tope numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid; antes numeric;
begin
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then raise exception 'No existe el concepto'; end if;
  if not public.es_coordinador_de(pid) then raise exception 'Solo el coordinador ajusta el tope de horas'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del ajuste'; end if;
  if p_tope is not null and p_tope < 0 then raise exception 'El tope no puede ser negativo'; end if;
  antes := public.tope_concepto(p_concept);
  insert into concepto_topes (concept_id, project_id, tope_manual, motivo, actualizado_por)
  values (p_concept, pid, p_tope, trim(p_motivo), public.my_email())
  on conflict (concept_id) do update set tope_manual = p_tope, motivo = trim(p_motivo), actualizado_por = public.my_email(), actualizado_en = now();
  insert into concepto_topes_historial (concept_id, project_id, accion, antes, despues, motivo, hecho_por)
  values (p_concept, pid, 'ajuste', antes, public.tope_concepto(p_concept), trim(p_motivo), public.my_email());
end $$;

-- Liberar horas extra a un concepto topado (coordinador)
create or replace function public.liberar_concepto(p_concept uuid, p_horas numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid; antes numeric;
begin
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then raise exception 'No existe el concepto'; end if;
  if not public.es_coordinador_de(pid) then raise exception 'Solo el coordinador libera horas'; end if;
  if coalesce(p_horas, 0) <= 0 then raise exception 'Pon cuántas horas se liberan'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la liberación'; end if;
  antes := public.tope_concepto(p_concept);
  insert into concepto_topes (concept_id, project_id, extra_hh, motivo, actualizado_por)
  values (p_concept, pid, p_horas, trim(p_motivo), public.my_email())
  on conflict (concept_id) do update set extra_hh = concepto_topes.extra_hh + p_horas, motivo = trim(p_motivo), actualizado_por = public.my_email(), actualizado_en = now();
  insert into concepto_topes_historial (concept_id, project_id, accion, antes, despues, horas, motivo, hecho_por)
  values (p_concept, pid, 'liberacion', antes, public.tope_concepto(p_concept), p_horas, trim(p_motivo), public.my_email());
end $$;

revoke all on function public.es_coordinador_de(uuid) from public, anon;
grant execute on function public.es_coordinador_de(uuid) to authenticated;
revoke all on function public.tope_concepto(uuid) from public, anon;
revoke all on function public.horas_track_concepto(uuid, bigint) from public, anon;
revoke all on function public.horas_por_concepto(uuid) from public, anon;
grant execute on function public.horas_por_concepto(uuid) to authenticated;
revoke all on function public.guardar_topes_auto(uuid, jsonb) from public, anon;
grant execute on function public.guardar_topes_auto(uuid, jsonb) to authenticated;
revoke all on function public.ajustar_tope(uuid, numeric, text) from public, anon;
grant execute on function public.ajustar_tope(uuid, numeric, text) to authenticated;
revoke all on function public.liberar_concepto(uuid, numeric, text) from public, anon;
grant execute on function public.liberar_concepto(uuid, numeric, text) to authenticated;

-- ── Candado en Track ─────────────────────────────────────────
-- Al empezar o capturar horas a un concepto (o moverlas a otro concepto): si ese concepto ya llegó a su tope, no se puede.
-- El registro que cruza el tope sí se termina (no se pierden horas); el siguiente ya no entra.
create or replace function public.candado_horas_concepto()
returns trigger language plpgsql security definer set search_path = public as $$
declare tope numeric; usadas numeric; pid uuid;
begin
  if new.concepto_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.concepto_id is not distinct from old.concepto_id then return new; end if;
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = new.concepto_id;
  if pid is not null and public.es_coordinador_de(pid) then return new; end if;
  tope := public.tope_concepto(new.concepto_id);
  if tope is null or tope <= 0 then return new; end if;
  usadas := coalesce((select previas_hh from concepto_topes where concept_id = new.concepto_id), 0)
          + public.horas_track_concepto(new.concepto_id, case when tg_op = 'UPDATE' then new.id end);
  if usadas >= tope then
    raise exception 'Concepto en su tope de horas (% h de % h): pide al coordinador que lo libere', round(usadas, 1), round(tope, 1);
  end if;
  return new;
end $$;
drop trigger if exists track_registros_candado on track_registros;
create trigger track_registros_candado before insert or update on track_registros for each row execute function public.candado_horas_concepto();
