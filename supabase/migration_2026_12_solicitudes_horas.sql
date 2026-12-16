-- Solicitudes de horas extra por concepto y modo del candado (dic 2026).
-- Requiere antes: migration_2026_12_track_topes.sql, migration_2026_12_jefes_comprobantes.sql y migration_2026_12_proyecto_bitacora.sql
-- 1. Modo del candado (app_config 'candado_horas'): 'aviso' (marca el concepto topado pero deja registrar, y deja constancia de
--    cada registro sobre el tope) o 'bloqueo' (no deja registrar hasta que se aprueben más horas). Lo cambian los coordinadores.
-- 2. Quien trabaja un concepto topado (o por toparse) pide más horas con motivo. Le llega al coordinador del proyecto
--    (o, si el proyecto no tiene, a su jefe directo; si tampoco, a los coordinadores). Aprueba (todas o menos) o rechaza con motivo.
--    Al aprobar se suman al tope del concepto. Todo queda registrado: solicitud, decisión, bitácora del proyecto y historial de topes.
-- Se puede correr más de una vez. Solo aditiva.

-- ── 1. Configuración y modo del candado ─────────────────────
create table if not exists app_config (
  clave          text primary key,
  valor          text not null,
  actualizado_por text not null default '',
  actualizado_en timestamptz not null default now()
);
alter table app_config enable row level security;
drop policy if exists "app_config: todos la leen" on app_config;
create policy "app_config: todos la leen" on app_config for select using (auth.uid() is not null);
insert into app_config (clave, valor, actualizado_por) values ('candado_horas', 'aviso', 'migración') on conflict (clave) do nothing;

create table if not exists app_config_historial (
  id bigint generated always as identity primary key,
  clave text not null, antes text, despues text not null, hecho_por text not null default '', hecho_en timestamptz not null default now()
);
alter table app_config_historial enable row level security;
drop policy if exists "app_config_historial: coordinadores" on app_config_historial;
create policy "app_config_historial: coordinadores" on app_config_historial for select using (public.is_coordinador() or public.ve_desempeno());

create or replace function public.modo_candado(p_modo text)
returns void language plpgsql security definer set search_path = public as $$
declare antes text;
begin
  if not public.is_coordinador() then raise exception 'Solo coordinadores cambian el modo del candado'; end if;
  if p_modo not in ('aviso', 'bloqueo') then raise exception 'Modo inválido'; end if;
  select valor into antes from app_config where clave = 'candado_horas';
  insert into app_config (clave, valor, actualizado_por) values ('candado_horas', p_modo, public.my_email())
  on conflict (clave) do update set valor = excluded.valor, actualizado_por = excluded.actualizado_por, actualizado_en = now();
  insert into app_config_historial (clave, antes, despues, hecho_por) values ('candado_horas', antes, p_modo, public.my_email());
end $$;
revoke all on function public.modo_candado(text) from public, anon;
grant execute on function public.modo_candado(text) to authenticated;

-- Registros hechos sobre el tope (en modo aviso, o por coordinadores): constancia de cada uno
create table if not exists horas_sobre_tope (
  id          bigint generated always as identity primary key,
  registro_id bigint,
  concept_id  uuid not null,
  project_id  uuid,
  email       text not null,
  usadas      numeric(10,2),
  tope        numeric(10,2),
  modo        text not null,
  en          timestamptz not null default now()
);
create index if not exists horas_sobre_tope_concepto on horas_sobre_tope(concept_id, en desc);
alter table horas_sobre_tope enable row level security;
drop policy if exists "horas_sobre_tope: quien la hizo, coordinadores e indicadores" on horas_sobre_tope;
create policy "horas_sobre_tope: quien la hizo, coordinadores e indicadores" on horas_sobre_tope for select
  using (email = public.my_email() or public.ve_desempeno() or (project_id is not null and public.es_coordinador_de(project_id)));

-- Candado con modo: en 'bloqueo' no deja; en 'aviso' deja y deja constancia. A coordinadores del proyecto no les aplica.
create or replace function public.candado_horas_concepto()
returns trigger language plpgsql security definer set search_path = public as $$
declare tope numeric; usadas numeric; pid uuid; modo text; coord boolean;
begin
  if new.concepto_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.concepto_id is not distinct from old.concepto_id then return new; end if;
  select d.project_id into pid from concepts c join disciplines d on d.id = c.discipline_id where c.id = new.concepto_id;
  tope := public.tope_concepto(new.concepto_id);
  if tope is null or tope <= 0 then return new; end if;
  usadas := coalesce((select previas_hh from concepto_topes where concept_id = new.concepto_id), 0)
          + public.horas_track_concepto(new.concepto_id, case when tg_op = 'UPDATE' then new.id end);
  if usadas < tope then return new; end if;
  coord := pid is not null and public.es_coordinador_de(pid);
  modo := coalesce((select valor from app_config where clave = 'candado_horas'), 'bloqueo');
  if modo = 'bloqueo' and not coord then
    raise exception 'Concepto en su tope de horas (% h de % h): pide más horas a tu coordinador desde Track', round(usadas, 1), round(tope, 1);
  end if;
  insert into horas_sobre_tope (registro_id, concept_id, project_id, email, usadas, tope, modo)
  values (new.id, new.concepto_id, pid, coalesce(new.email, public.my_email(), ''), round(usadas, 2), round(tope, 2), case when coord then 'coordinador' else modo end);
  return new;
end $$;

-- ── 2. Solicitudes de horas extra ────────────────────────────
create table if not exists solicitudes_horas (
  id              bigint generated always as identity primary key,
  concept_id      uuid not null references concepts(id) on delete cascade,
  project_id      uuid not null references projects(id) on delete cascade,
  solicitante     text not null default public.my_email(),
  horas           numeric(8,2) not null check (horas > 0 and horas <= 500),
  motivo          text not null check (length(trim(motivo)) > 0),
  usadas_al_pedir numeric(10,2),
  tope_al_pedir   numeric(10,2),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  horas_aprobadas numeric(8,2),
  resuelto_por    text,
  resuelto_en     timestamptz,
  comentario      text not null default '',
  creado_en       timestamptz not null default now()
);
create index if not exists solicitudes_horas_estado on solicitudes_horas(estado, project_id);
create index if not exists solicitudes_horas_concepto on solicitudes_horas(concept_id, creado_en desc);
create unique index if not exists solicitudes_horas_una_pendiente on solicitudes_horas(concept_id, solicitante) where estado = 'pendiente';

-- ¿Me toca aprobar las horas de este proyecto para esta persona? Coordinador del proyecto; si no hay, su jefe directo;
-- si tampoco, cualquier coordinador. Nadie aprueba lo suyo.
create or replace function public.aprueba_horas(p_project uuid, p_solicitante text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when lower(p_solicitante) = public.my_email() then false
    when exists (select 1 from project_members m where m.project_id = p_project and m.rol = 'coordinador') then
      exists (select 1 from project_members m where m.project_id = p_project and m.rol = 'coordinador' and lower(m.email) = public.my_email())
      or public.is_coordinador()
    when exists (select 1 from directorio d join directorio j on j.email = d.jefe_email and j.activo where d.email = lower(p_solicitante)) then
      public.es_jefe_de(p_solicitante) or public.is_coordinador()
    else public.is_coordinador()
  end;
$$;
revoke all on function public.aprueba_horas(uuid, text) from public, anon;
grant execute on function public.aprueba_horas(uuid, text) to authenticated;

alter table solicitudes_horas enable row level security;
drop policy if exists "solicitudes_horas: quien pide, quien aprueba e indicadores" on solicitudes_horas;
create policy "solicitudes_horas: quien pide, quien aprueba e indicadores" on solicitudes_horas for select
  using (auth.uid() is not null and (solicitante = public.my_email() or public.aprueba_horas(project_id, solicitante) or public.ve_desempeno()));
-- Sin políticas de escritura: solo las funciones.

create or replace function public.solicitar_horas(p_concept uuid, p_horas numeric, p_motivo text)
returns solicitudes_horas language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); pid uuid; r solicitudes_horas; ck text; usadas numeric;
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión'; end if;
  select d.project_id, c.key into pid, ck from concepts c join disciplines d on d.id = c.discipline_id where c.id = p_concept;
  if pid is null then raise exception 'No existe el concepto'; end if;
  if coalesce(p_horas, 0) <= 0 then raise exception 'Pon cuántas horas necesitas'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Explica para qué necesitas las horas'; end if;
  if exists (select 1 from solicitudes_horas where concept_id = p_concept and solicitante = yo and estado = 'pendiente') then
    raise exception 'Ya tienes una solicitud pendiente para este concepto';
  end if;
  usadas := coalesce((select previas_hh from concepto_topes where concept_id = p_concept), 0) + public.horas_track_concepto(p_concept);
  insert into solicitudes_horas (concept_id, project_id, solicitante, horas, motivo, usadas_al_pedir, tope_al_pedir)
  values (p_concept, pid, yo, round(p_horas, 2), left(trim(p_motivo), 500), round(usadas, 2), public.tope_concepto(p_concept))
  returning * into r;
  perform public.bitacora(pid, 'horas', 'Solicitud de ' || r.horas || ' h extra para ' || ck || ' (' || coalesce((select nombre from directorio where email = yo), yo) || ')',
                          jsonb_build_object('solicitud', r.id, 'concepto', ck, 'horas', r.horas, 'motivo', r.motivo));
  return r;
end $$;

create or replace function public.resolver_solicitud_horas(p_id bigint, p_aprobar boolean, p_horas numeric default null, p_comentario text default '')
returns void language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); r solicitudes_horas; h numeric; antes numeric; ck text;
begin
  select * into r from solicitudes_horas where id = p_id for update;
  if not found then raise exception 'No existe la solicitud'; end if;
  if r.estado <> 'pendiente' then raise exception 'La solicitud ya está %', r.estado; end if;
  if not public.aprueba_horas(r.project_id, r.solicitante) then raise exception 'Esta solicitud la aprueba el coordinador del proyecto'; end if;
  if not p_aprobar and coalesce(trim(p_comentario), '') = '' then raise exception 'Escribe por qué se rechaza'; end if;
  h := case when p_aprobar then coalesce(p_horas, r.horas) end;
  if p_aprobar and (h is null or h <= 0) then raise exception 'Pon cuántas horas se aprueban'; end if;
  select key into ck from concepts where id = r.concept_id;
  if p_aprobar then
    antes := public.tope_concepto(r.concept_id);
    insert into concepto_topes (concept_id, project_id, extra_hh, motivo, actualizado_por)
    values (r.concept_id, r.project_id, h, 'Solicitud #' || r.id || ': ' || r.motivo, yo)
    on conflict (concept_id) do update set extra_hh = concepto_topes.extra_hh + h, motivo = excluded.motivo, actualizado_por = yo, actualizado_en = now();
    insert into concepto_topes_historial (concept_id, project_id, accion, antes, despues, horas, motivo, hecho_por)
    values (r.concept_id, r.project_id, 'liberacion', antes, public.tope_concepto(r.concept_id), h, 'Solicitud #' || r.id || ' de ' || r.solicitante || ': ' || r.motivo, yo);
  end if;
  update solicitudes_horas set estado = case when p_aprobar then 'aprobada' else 'rechazada' end, horas_aprobadas = h,
         resuelto_por = yo, resuelto_en = now(), comentario = left(coalesce(trim(p_comentario), ''), 500)
   where id = p_id;
  perform public.bitacora(r.project_id, 'horas',
    case when p_aprobar then 'Se aprobaron ' || h || ' h extra para ' || ck else 'Se rechazó la solicitud de ' || r.horas || ' h para ' || ck end,
    jsonb_build_object('solicitud', r.id, 'concepto', ck, 'solicitante', r.solicitante, 'horas', h, 'motivo', nullif(trim(p_comentario), '')));
end $$;

create or replace function public.cancelar_solicitud_horas(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update solicitudes_horas set estado = 'cancelada', resuelto_por = public.my_email(), resuelto_en = now()
   where id = p_id and solicitante = public.my_email() and estado = 'pendiente';
  if not found then raise exception 'No hay una solicitud pendiente tuya con ese número'; end if;
end $$;

revoke all on function public.solicitar_horas(uuid, numeric, text) from public, anon;
grant execute on function public.solicitar_horas(uuid, numeric, text) to authenticated;
revoke all on function public.resolver_solicitud_horas(bigint, boolean, numeric, text) from public, anon;
grant execute on function public.resolver_solicitud_horas(bigint, boolean, numeric, text) to authenticated;
revoke all on function public.cancelar_solicitud_horas(bigint) from public, anon;
grant execute on function public.cancelar_solicitud_horas(bigint) to authenticated;
