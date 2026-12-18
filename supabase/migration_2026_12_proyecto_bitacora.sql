-- Bitácora y color de cada proyecto (dic 2026).
-- Requiere antes: migration_2026_11_directorio.sql, migration_aditivas.sql, migration_2026_11_track.sql y migration_2026_11_estado_inactivo.sql
-- 1. proyecto_bitacora: todo lo que le pasa a un proyecto queda en una línea de tiempo (cambios de estado, pausas,
--    estimaciones enviadas o regresadas a borrador, aditivas, cambios de equipo) más notas a mano del equipo.
--    Se llena sola con triggers; las notas las agrega quien puede trabajar el proyecto.
-- 2. projects.color: color propio de cada proyecto para reconocerlo en toda la app.
-- 3. ultimo_movimiento(): última actividad de cada proyecto (bitácora, estimaciones o horas en Track) para avisar
--    de proyectos abandonados.
-- Se puede correr más de una vez. Solo aditiva.

alter table projects add column if not exists color text;

create table if not exists proyecto_bitacora (
  id          bigint generated always as identity primary key,
  project_id  uuid not null references projects(id) on delete cascade,
  tipo        text not null,          -- estado, pausa, estimacion, aditiva, equipo, nota, alta
  titulo      text not null,
  detalle     jsonb not null default '{}'::jsonb,
  hecho_por   text not null default '',
  hecho_en    timestamptz not null default now()
);
create index if not exists proyecto_bitacora_proyecto on proyecto_bitacora(project_id, hecho_en desc);
alter table proyecto_bitacora enable row level security;
drop policy if exists "proyecto_bitacora: todos la ven" on proyecto_bitacora;
create policy "proyecto_bitacora: todos la ven" on proyecto_bitacora for select using (public.puede_ver_proyectos());
drop policy if exists "proyecto_bitacora: el equipo agrega notas" on proyecto_bitacora;
create policy "proyecto_bitacora: el equipo agrega notas" on proyecto_bitacora for insert
  with check (tipo = 'nota' and public.can_access_project(project_id) and hecho_por = public.my_email());

create or replace function public.bitacora(p_project uuid, p_tipo text, p_titulo text, p_detalle jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  -- Si el proyecto ya no existe (se está borrando en cascada), no se anota: si no, el borrado truena por la llave
  insert into proyecto_bitacora (project_id, tipo, titulo, detalle, hecho_por)
  select p_project, p_tipo, p_titulo, coalesce(p_detalle, '{}'::jsonb), coalesce(public.my_email(), 'sistema')
   where exists (select 1 from projects where id = p_project);
$$;
revoke all on function public.bitacora(uuid, text, text, jsonb) from public, anon, authenticated;

-- Proyecto: alta, cambio de estado y motivo de pausa (el autoguardado reescribe todo: solo cuenta si cambió)
create or replace function public.bitacora_projects()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.bitacora(new.id, 'alta', 'Se dio de alta el proyecto');
  else
    if new.status is distinct from old.status then
      perform public.bitacora(new.id, case when new.status = 'Pausado' then 'pausa' else 'estado' end,
        'Estado: ' || coalesce(old.status, '—') || ' → ' || coalesce(new.status, '—'),
        jsonb_build_object('antes', old.status, 'despues', new.status, 'motivo', new.motivo_pausa));
    elsif new.motivo_pausa is distinct from old.motivo_pausa and new.status = 'Pausado' then
      perform public.bitacora(new.id, 'pausa', 'Motivo de pausa: ' || coalesce(new.motivo_pausa, '—'), jsonb_build_object('motivo', new.motivo_pausa));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists projects_bitacora on projects;
create trigger projects_bitacora after insert or update on projects for each row execute function public.bitacora_projects();

-- Estimaciones: enviada, regresada a borrador, borrada
create or replace function public.bitacora_estimations()
returns trigger language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if tg_op = 'DELETE' then
    n := '#' || lpad(old.number::text, 3, '0');
    perform public.bitacora(old.project_id, 'estimacion', 'Se borró la estimación ' || n, jsonb_build_object('numero', old.number, 'estado', old.status));
    return old;
  end if;
  n := '#' || lpad(new.number::text, 3, '0');
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.bitacora(new.project_id, 'estimacion',
      case when new.status = 'Enviada' then 'Se envió la estimación ' || n else 'La estimación ' || n || ' regresó a ' || new.status end,
      jsonb_build_object('numero', new.number, 'estado', new.status, 'estimacion_id', new.id, 'periodo', concat_ws(' a ', new.period_from, new.period_to)));
  end if;
  return new;
end $$;
drop trigger if exists estimations_bitacora on estimations;
create trigger estimations_bitacora after update or delete on estimations for each row execute function public.bitacora_estimations();

-- Aditivas: alta y cambios de estado
create or replace function public.bitacora_aditivas()
returns trigger language plpgsql security definer set search_path = public as $$
declare n text := 'Aditiva #' || lpad(coalesce(new.number, 0)::text, 3, '0');
begin
  if tg_op = 'INSERT' then
    perform public.bitacora(new.project_id, 'aditiva', 'Se creó la ' || n, jsonb_build_object('numero', new.number, 'estado', new.status));
  elsif new.status is distinct from old.status then
    perform public.bitacora(new.project_id, 'aditiva', n || ': ' || coalesce(old.status, '—') || ' → ' || new.status, jsonb_build_object('numero', new.number, 'antes', old.status, 'despues', new.status));
  end if;
  return new;
end $$;
drop trigger if exists aditivas_bitacora on aditivas;
create trigger aditivas_bitacora after insert or update on aditivas for each row execute function public.bitacora_aditivas();

-- Equipo: altas y bajas
create or replace function public.bitacora_members()
returns trigger language plpgsql security definer set search_path = public as $$
declare r project_members; quien text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select coalesce(nombre, r.email) into quien from directorio where email = lower(r.email);
  perform public.bitacora(r.project_id, 'equipo',
    case when tg_op = 'DELETE' then 'Salió del equipo: ' else 'Entró al equipo: ' end || coalesce(quien, r.email) || ' (' || r.rol || ')',
    jsonb_build_object('email', r.email, 'rol', r.rol));
  return r;
end $$;
drop trigger if exists project_members_bitacora on project_members;
create trigger project_members_bitacora after insert or delete on project_members for each row execute function public.bitacora_members();

-- Historia previa (una sola vez): estimaciones enviadas y estados de las aditivas
do $$
begin
  if not exists (select 1 from proyecto_bitacora) then
    insert into proyecto_bitacora (project_id, tipo, titulo, detalle, hecho_por, hecho_en)
    select e.project_id, 'estimacion', 'Se envió la estimación #' || lpad(e.number::text, 3, '0'),
           jsonb_build_object('numero', e.number, 'estado', e.status, 'estimacion_id', e.id, 'historico', true), 'historial',
           coalesce(e.enviada_at, e.period_to::timestamptz, e.created_at)
      from estimations e where e.status = 'Enviada';
    insert into proyecto_bitacora (project_id, tipo, titulo, detalle, hecho_por, hecho_en)
    select a.project_id, 'aditiva', 'Aditiva #' || lpad(coalesce(a.number, 0)::text, 3, '0') || ': ' || coalesce(h->>'status', '—'),
           jsonb_build_object('numero', a.number, 'despues', h->>'status', 'historico', true), 'historial',
           coalesce(case when h->>'date' ~ '^\d{4}-\d{2}-\d{2}' then (h->>'date')::timestamptz end, a.created_at)
      from aditivas a, jsonb_array_elements(case when jsonb_typeof(a.status_history) = 'array' then a.status_history else '[]'::jsonb end) h;
    insert into proyecto_bitacora (project_id, tipo, titulo, detalle, hecho_por, hecho_en)
    select p.id, 'alta', 'Se dio de alta el proyecto', jsonb_build_object('historico', true), 'historial', p.created_at from projects p;
  end if;
end $$;

-- Última actividad de cada proyecto: bitácora, estimaciones y horas en Track
create or replace function public.ultimo_movimiento()
returns table (project_id uuid, ultimo timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, greatest(
    (select max(b.hecho_en) from proyecto_bitacora b where b.project_id = p.id and b.tipo <> 'alta'),
    (select max(coalesce(e.enviada_at, e.created_at)) from estimations e where e.project_id = p.id),
    (select max(r.inicio) from track_registros r join track_proyectos t on t.id = r.proyecto_id where t.project_id = p.id),
    p.created_at)
  from projects p where public.puede_ver_proyectos();
$$;
revoke all on function public.ultimo_movimiento() from public, anon;
grant execute on function public.ultimo_movimiento() to authenticated;
