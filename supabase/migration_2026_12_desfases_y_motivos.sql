-- Desfases y motivos (dic 2026).
-- 1) estimacion_desfases: al enviar una estimación que no coincide con lo proyectado para su mes, quien la envía escribe
--    por qué (mínimo 50 palabras). Lo ven quien la escribió y de coordinador para arriba (coordinadores, PMO/Indicadores,
--    Dirección General). No se edita ni se borra.
-- 2) motivos_horas: al registrar horas en un concepto que ya pasó el 80 % de su tope, la persona elige un motivo de la
--    lista (y comenta si es "Otro"); una vez por concepto y mes. Sirve para estadística.
-- Se puede correr más de una vez. Requiere antes: migration_2026_12_avisos_sobre_tope.sql y migration_2026_12_track_topes.sql.

-- ── 1. Desfases de estimación contra proyección ──
create table if not exists estimacion_desfases (
  id             bigint generated always as identity primary key,
  project_id     uuid not null references projects(id) on delete cascade,
  estimation_id  uuid not null references estimations(id) on delete cascade,
  mes            text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  proyectado     numeric(14,2) not null default 0,
  estimado       numeric(14,2) not null default 0,
  detalle        jsonb not null default '[]'::jsonb,   -- conceptos que no cuadran: [{ key, descripcion, proyectado, estimado }]
  nota           text not null check (array_length(regexp_split_to_array(trim(nota), '\s+'), 1) >= 50),
  creado_por     text not null default public.my_email(),
  creado_en      timestamptz not null default now()
);
create index if not exists estimacion_desfases_proyecto on estimacion_desfases(project_id, creado_en desc);
alter table estimacion_desfases enable row level security;

drop policy if exists "estimacion_desfases: la ve quien la escribió o de coordinador para arriba" on estimacion_desfases;
create policy "estimacion_desfases: la ve quien la escribió o de coordinador para arriba" on estimacion_desfases for select
  using (creado_por = public.my_email() or public.is_coordinador() or public.ve_desempeno() or public.es_direccion_general());
drop policy if exists "estimacion_desfases: la escribe quien envía la estimación" on estimacion_desfases;
create policy "estimacion_desfases: la escribe quien envía la estimación" on estimacion_desfases for insert
  with check (public.can_access_project(project_id) and creado_por = public.my_email());

-- ── 2. Motivos de horas sobre el 80 % del tope ──
create table if not exists motivos_horas (
  id          bigint generated always as identity primary key,
  concept_id  uuid not null references concepts(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  email       text not null check (email = lower(email)),
  motivo      text not null,
  comentario  text not null default '',
  usadas      numeric(10,2),
  tope        numeric(10,2),
  pct         numeric(6,1),
  creado_en   timestamptz not null default now()
);
create index if not exists motivos_horas_concepto on motivos_horas(concept_id, email, creado_en desc);
alter table motivos_horas enable row level security;

drop policy if exists "motivos_horas: los ve la persona, su coordinador o quien ve todo Track" on motivos_horas;
create policy "motivos_horas: los ve la persona, su coordinador o quien ve todo Track" on motivos_horas for select
  using (email = public.my_email() or public.es_coordinador_de(project_id) or public.ve_todo_track() or public.ve_desempeno());
-- Sin políticas de escritura: solo por la función registrar_motivo_horas

create or replace function public.registrar_motivo_horas(p_concept uuid, p_motivo text, p_comentario text)
returns motivos_horas language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); pid uuid; r motivos_horas; v_tope numeric; v_usadas numeric;
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión'; end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then raise exception 'Elige un motivo'; end if;
  if p_motivo ilike 'Otro%' and length(trim(coalesce(p_comentario, ''))) < 10 then raise exception 'Explica el motivo (al menos 10 caracteres)'; end if;
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then raise exception 'No existe el concepto'; end if;
  v_tope := public.tope_concepto(p_concept);
  v_usadas := coalesce((select previas_hh from concepto_topes where concept_id = p_concept), 0) + public.horas_track_concepto(p_concept);
  insert into motivos_horas (concept_id, project_id, email, motivo, comentario, usadas, tope, pct)
  values (p_concept, pid, yo, trim(p_motivo), trim(coalesce(p_comentario, '')), round(v_usadas, 2), round(v_tope, 2),
          case when v_tope > 0 then round(v_usadas / v_tope * 100, 1) end)
  returning * into r;
  return r;
end $$;
revoke all on function public.registrar_motivo_horas(uuid, text, text) from public, anon;
grant execute on function public.registrar_motivo_horas(uuid, text, text) to authenticated;

-- estado_tope: además dice el porcentaje y si la persona ya dio su motivo este mes para ese concepto
create or replace function public.estado_tope(p_concept uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare pid uuid; tope numeric; usadas numeric; modo text;
begin
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then return null; end if;
  tope := public.tope_concepto(p_concept);
  usadas := coalesce((select previas_hh from concepto_topes where concept_id = p_concept), 0) + public.horas_track_concepto(p_concept);
  modo := coalesce((select valor from app_config where clave = 'candado_horas'), 'aviso');
  return json_build_object(
    'project_id', pid, 'tope', round(tope, 2), 'usadas', round(usadas, 2),
    'pct', case when tope > 0 then round(usadas / tope * 100, 1) end,
    'topado', tope is not null and tope > 0 and usadas >= tope,
    'modo', modo, 'coordinador', public.es_coordinador_de(pid),
    'avisado_hoy', exists (select 1 from avisos_sobre_tope a where a.concept_id = p_concept and a.email = public.my_email()
                           and (a.creado_en at time zone 'America/Monterrey')::date = (now() at time zone 'America/Monterrey')::date),
    'motivo_mes', exists (select 1 from motivos_horas m where m.concept_id = p_concept and m.email = public.my_email()
                          and to_char(m.creado_en at time zone 'America/Monterrey', 'YYYY-MM') = to_char(now() at time zone 'America/Monterrey', 'YYYY-MM'))
  );
end $$;
