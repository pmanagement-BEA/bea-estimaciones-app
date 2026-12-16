-- Avisos de horas sobre el tope (dic 2026). Mientras el candado está en modo 'aviso', quien va a registrar horas en un
-- concepto que ya llegó a su tope tiene que escribir por qué; su coordinador (mismo que aprueba horas extra:
-- coordinador del proyecto → jefe directo → coordinadores) recibe el aviso y lo marca como enterado.
-- El modo 'bloqueo' (migration_2026_12_solicitudes_horas.sql) queda listo para prenderlo después desde Indicadores.
-- Requiere antes: migration_2026_12_track_topes.sql y migration_2026_12_solicitudes_horas.sql.
-- Se puede correr más de una vez.

create table if not exists avisos_sobre_tope (
  id          bigint generated always as identity primary key,
  concept_id  uuid not null references concepts(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  email       text not null default public.my_email(),
  mensaje     text not null check (length(trim(mensaje)) >= 10),
  usadas      numeric(10,2),
  tope        numeric(10,2),
  creado_en   timestamptz not null default now(),
  visto_por   text,
  visto_en    timestamptz,
  respuesta   text
);
create index if not exists avisos_sobre_tope_concepto on avisos_sobre_tope(concept_id, email, creado_en desc);
create index if not exists avisos_sobre_tope_pendientes on avisos_sobre_tope(project_id) where visto_en is null;

alter table avisos_sobre_tope enable row level security;
drop policy if exists "avisos_sobre_tope: quien avisa, su coordinador e indicadores" on avisos_sobre_tope;
create policy "avisos_sobre_tope: quien avisa, su coordinador e indicadores" on avisos_sobre_tope for select
  using (auth.uid() is not null and (email = public.my_email() or public.aprueba_horas(project_id, email) or public.ve_desempeno()));
-- Sin políticas de escritura: solo las funciones.

/** Estado del concepto para Track: tope, usadas, si está topado, modo del candado, si soy su coordinador y si ya avisé hoy. */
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
    'topado', tope is not null and tope > 0 and usadas >= tope,
    'modo', modo, 'coordinador', public.es_coordinador_de(pid),
    'avisado_hoy', exists (select 1 from avisos_sobre_tope a where a.concept_id = p_concept and a.email = public.my_email()
                           and (a.creado_en at time zone 'America/Monterrey')::date = (now() at time zone 'America/Monterrey')::date)
  );
end $$;

create or replace function public.avisar_sobre_tope(p_concept uuid, p_mensaje text)
returns avisos_sobre_tope language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); pid uuid; r avisos_sobre_tope; tope numeric; usadas numeric;
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión'; end if;
  if length(trim(coalesce(p_mensaje, ''))) < 10 then raise exception 'Explica con al menos 10 caracteres por qué vas a meter más horas'; end if;
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then raise exception 'No existe el concepto'; end if;
  tope := public.tope_concepto(p_concept);
  usadas := coalesce((select previas_hh from concepto_topes where concept_id = p_concept), 0) + public.horas_track_concepto(p_concept);
  insert into avisos_sobre_tope (concept_id, project_id, email, mensaje, usadas, tope)
  values (p_concept, pid, yo, trim(p_mensaje), round(usadas, 2), round(tope, 2)) returning * into r;
  return r;
end $$;

create or replace function public.enterado_sobre_tope(p_id bigint, p_respuesta text default null)
returns avisos_sobre_tope language plpgsql security definer set search_path = public as $$
declare r avisos_sobre_tope;
begin
  select * into r from avisos_sobre_tope where id = p_id;
  if r.id is null then raise exception 'No existe el aviso'; end if;
  if not public.aprueba_horas(r.project_id, r.email) then raise exception 'Solo su coordinador lo marca como enterado'; end if;
  update avisos_sobre_tope set visto_por = public.my_email(), visto_en = now(), respuesta = nullif(trim(coalesce(p_respuesta, '')), '')
  where id = p_id returning * into r;
  return r;
end $$;

revoke all on function public.estado_tope(uuid) from public, anon;
revoke all on function public.avisar_sobre_tope(uuid, text) from public, anon;
revoke all on function public.enterado_sobre_tope(bigint, text) from public, anon;
grant execute on function public.estado_tope(uuid) to authenticated;
grant execute on function public.avisar_sobre_tope(uuid, text) to authenticated;
grant execute on function public.enterado_sobre_tope(bigint, text) to authenticated;
