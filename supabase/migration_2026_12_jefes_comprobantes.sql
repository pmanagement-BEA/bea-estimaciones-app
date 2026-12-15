-- Jefe directo y comprobantes de ausencias (dic 2026).
-- Requiere antes: migration_2026_11_directorio.sql, migration_2026_11_ausencias_anuncios.sql,
--   migration_2026_11_rh_vacaciones.sql y migration_2026_12_woffu_import.sql
-- 1. Cada persona tiene un jefe directo en el Directorio. Sus ausencias las aprueba ese jefe;
--    RH (administradores del checador) solo las ve. Si alguien no tiene jefe, aprueba RH.
-- 2. Los motivos médicos y similares piden comprobante obligatorio (archivo) y quien aprueba
--    tiene que marcar que lo revisó.
-- Se puede correr más de una vez. Solo aditiva: no borra datos.
-- La precarga de jefes va aparte: datos_2026_12_jefes_directos.sql

-- ── 1. Jefe directo ──────────────────────────────────────────
alter table directorio add column if not exists jefe_email text;
alter table directorio drop constraint if exists directorio_jefe_fk;
alter table directorio add constraint directorio_jefe_fk foreign key (jefe_email) references directorio(email) on update cascade on delete set null;
alter table directorio drop constraint if exists directorio_jefe_no_si_mismo;
alter table directorio add constraint directorio_jefe_no_si_mismo check (jefe_email is null or jefe_email <> email);

-- ¿Soy el jefe directo de esta persona?
create or replace function public.es_jefe_de(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from directorio d
                  where d.email = lower(p_email) and d.jefe_email = public.my_email());
$$;

-- ¿Me toca aprobar las ausencias de esta persona? Su jefe directo (activo); si no tiene, RH.
create or replace function public.aprueba_ausencias_de(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when lower(p_email) = public.my_email() then false
    when exists (select 1 from directorio d join directorio j on j.email = d.jefe_email and j.activo
                  where d.email = lower(p_email)) then public.es_jefe_de(p_email)
    else public.es_admin_checador()
  end;
$$;

-- Asignar el jefe: coordinadores y RH (RH no edita el resto del Directorio)
create or replace function public.asignar_jefe(p_email text, p_jefe text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_coordinador() or public.es_admin_checador()) then raise exception 'Solo coordinadores o RH asignan jefes'; end if;
  if nullif(trim(p_jefe), '') is not null and lower(trim(p_jefe)) = lower(trim(p_email)) then raise exception 'Una persona no puede ser su propio jefe'; end if;
  update directorio set jefe_email = lower(nullif(trim(p_jefe), '')) where email = lower(trim(p_email));
  if not found then raise exception 'No existe esa persona en el Directorio'; end if;
end $$;

revoke all on function public.es_jefe_de(text) from public, anon;
grant execute on function public.es_jefe_de(text) to authenticated;
revoke all on function public.aprueba_ausencias_de(text) from public, anon;
grant execute on function public.aprueba_ausencias_de(text) to authenticated;
revoke all on function public.asignar_jefe(text, text) from public, anon;
grant execute on function public.asignar_jefe(text, text) to authenticated;

-- El jefe ve las ausencias y los saldos de su equipo
drop policy if exists "ausencias: jefe ve su equipo" on ausencias;
create policy "ausencias: jefe ve su equipo" on ausencias for select using (public.es_jefe_de(email));
drop policy if exists "ausencia_asignaciones: jefe ve su equipo" on ausencia_asignaciones;
create policy "ausencia_asignaciones: jefe ve su equipo" on ausencia_asignaciones for select using (public.es_jefe_de(email));

-- ── 2. Comprobantes ──────────────────────────────────────────
alter table ausencia_motivos add column if not exists requiere_documento boolean not null default false;
alter table ausencia_motivos add column if not exists documento_tipo text not null default '';

update ausencia_motivos m set requiere_documento = true, documento_tipo = v.tipo
  from (values
    ('Incapacidad (médica)', 'Incapacidad del IMSS'),
    ('Enfermedad', 'Incapacidad del IMSS o justificante médico'),
    ('Consultas médicas / análisis', 'Constancia de consulta o del laboratorio'),
    ('Maternidad', 'Certificado de incapacidad por maternidad del IMSS'),
    ('Paternidad', 'Acta de nacimiento o constancia de adopción'),
    ('Defunción', 'Acta de defunción'),
    ('Boda', 'Acta de matrimonio')
  ) v(nombre, tipo)
 where m.nombre = v.nombre and m.documento_tipo = '';

alter table ausencias add column if not exists documento text;                -- ruta en el bucket ausencias-docs
alter table ausencias add column if not exists documento_revisado_por text;
alter table ausencias add column if not exists documento_revisado_en timestamptz;

-- Bucket privado: <email>/<archivo>. Sube la persona (o RH); leen la persona, su jefe y RH. No se borra ni se cambia.
insert into storage.buckets (id, name, public) values ('ausencias-docs', 'ausencias-docs', false) on conflict (id) do nothing;
drop policy if exists "ausencias-docs: leer" on storage.objects;
create policy "ausencias-docs: leer" on storage.objects for select
  using (bucket_id = 'ausencias-docs' and auth.uid() is not null and (
    (storage.foldername(name))[1] = public.my_email()
    or public.es_admin_checador()
    or public.es_jefe_de((storage.foldername(name))[1])));
drop policy if exists "ausencias-docs: subir" on storage.objects;
create policy "ausencias-docs: subir" on storage.objects for insert
  with check (bucket_id = 'ausencias-docs' and auth.uid() is not null and (
    (storage.foldername(name))[1] = public.my_email() or public.es_admin_checador()));

-- ── 3. Funciones de ausencias con jefe y comprobante ─────────
-- Solicitar: ahora recibe la ruta del comprobante. Si el motivo lo pide, sin comprobante no se envía.
drop function if exists public.solicitar_ausencia(bigint, date, date, text, text);
create or replace function public.solicitar_ausencia(p_motivo bigint, p_inicio date, p_fin date, p_observaciones text default '', p_email text default null, p_documento text default null)
returns ausencias language plpgsql security definer set search_path = public as $$
declare
  yo    text := public.my_email();
  quien text := lower(trim(coalesce(nullif(p_email, ''), public.my_email())));
  admin boolean := public.es_admin_checador();
  n     int;
  r     ausencias;
  mot   ausencia_motivos;
  disp  numeric;
  sinGoce numeric := 0;
  doc   text := nullif(trim(coalesce(p_documento, '')), '');
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión'; end if;
  if quien <> yo and not admin then raise exception 'Solo puedes solicitar ausencias para ti'; end if;
  select * into mot from ausencia_motivos where id = p_motivo and activo;
  if not found then raise exception 'Elige un motivo válido'; end if;
  if p_inicio is null or p_fin is null then raise exception 'Pon la fecha de inicio y de fin'; end if;
  if p_fin < p_inicio then raise exception 'La fecha fin debe ser igual o después del inicio'; end if;
  if p_fin - p_inicio > 366 then raise exception 'El periodo es demasiado largo'; end if;
  if mot.requiere_documento and doc is null then
    raise exception 'Este motivo necesita comprobante: sube %', coalesce(nullif(mot.documento_tipo, ''), 'el documento');
  end if;
  if doc is not null and split_part(doc, '/', 1) <> quien then raise exception 'El comprobante no corresponde a esta persona'; end if;
  n := public.dias_laborables(p_inicio, p_fin);
  if n = 0 then raise exception 'En esas fechas no hay días laborables'; end if;
  perform pg_advisory_xact_lock(hashtext('ausencia:' || quien));
  if exists (select 1 from ausencias where email = quien and estado in ('pendiente', 'aprobada') and inicio <= p_fin and fin >= p_inicio) then
    raise exception 'Ya hay una solicitud pendiente o aprobada que se cruza con esas fechas';
  end if;
  -- Vacaciones (motivos con saldo): lo que no alcance del saldo queda como días sin goce de sueldo
  if mot.con_saldo and exists (select 1 from ausencia_asignaciones where email = quien and motivo_id = p_motivo) then
    disp := public.saldo_ausencia(quien, p_motivo);
    sinGoce := greatest(0, n - greatest(disp, 0));
  end if;
  -- RH registrándola para otra persona: queda aprobada (y su comprobante, revisado por RH)
  insert into ausencias (email, motivo_id, inicio, fin, dias, dias_sin_goce, observaciones, estado, solicitado_por, resuelto_por, resuelto_en,
                         documento, documento_revisado_por, documento_revisado_en)
  values (quien, p_motivo, p_inicio, p_fin, n, sinGoce, left(coalesce(trim(p_observaciones), ''), 300),
          case when quien <> yo then 'aprobada' else 'pendiente' end, yo,
          case when quien <> yo then yo end, case when quien <> yo then now() end,
          doc, case when quien <> yo and doc is not null then yo end, case when quien <> yo and doc is not null then now() end)
  returning * into r;
  return r;
end $$;
revoke all on function public.solicitar_ausencia(bigint, date, date, text, text, text) from public, anon;
grant execute on function public.solicitar_ausencia(bigint, date, date, text, text, text) to authenticated;

-- Aprobar o rechazar: el jefe directo (o RH si la persona no tiene jefe).
-- Si el motivo pide comprobante, para aprobar hay que confirmar que se revisó.
drop function if exists public.resolver_ausencia(bigint, boolean, text);
create or replace function public.resolver_ausencia(p_id bigint, p_aprobar boolean, p_comentario text default '', p_documento_revisado boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); r ausencias; pide boolean;
begin
  select * into r from ausencias where id = p_id for update;
  if not found then raise exception 'No existe la solicitud'; end if;
  if r.estado <> 'pendiente' then raise exception 'La solicitud ya está %', r.estado; end if;
  if r.email = yo then raise exception 'Tu propia solicitud la aprueba tu jefe directo'; end if;
  if not public.aprueba_ausencias_de(r.email) then raise exception 'Esta solicitud la aprueba el jefe directo de la persona'; end if;
  if not p_aprobar and coalesce(trim(p_comentario), '') = '' then raise exception 'Escribe por qué se rechaza'; end if;
  select requiere_documento into pide from ausencia_motivos where id = r.motivo_id;
  if p_aprobar and coalesce(pide, false) then
    if r.documento is null then raise exception 'Falta el comprobante: no se puede aprobar sin él'; end if;
    if not p_documento_revisado then raise exception 'Abre el comprobante y marca que lo revisaste antes de aprobar'; end if;
  end if;
  update ausencias set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
         resuelto_por = yo, resuelto_en = now(), comentario = left(coalesce(trim(p_comentario), ''), 300),
         documento_revisado_por = case when p_aprobar and r.documento is not null then yo else documento_revisado_por end,
         documento_revisado_en = case when p_aprobar and r.documento is not null then now() else documento_revisado_en end
   where id = p_id;
end $$;
revoke all on function public.resolver_ausencia(bigint, boolean, text, boolean) from public, anon;
grant execute on function public.resolver_ausencia(bigint, boolean, text, boolean) to authenticated;

-- Cancelar: la persona (pendiente, o aprobada que no ha empezado), su jefe o RH.
create or replace function public.cancelar_ausencia(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); r ausencias; hoy date := (now() at time zone 'America/Monterrey')::date; manda boolean;
begin
  select * into r from ausencias where id = p_id for update;
  if not found then raise exception 'No existe la solicitud'; end if;
  manda := public.es_admin_checador() or public.es_jefe_de(r.email);
  if r.email <> yo and not manda then raise exception 'No puedes cancelar esta solicitud'; end if;
  if r.estado not in ('pendiente', 'aprobada') then raise exception 'La solicitud ya está %', r.estado; end if;
  if r.email = yo and not manda and r.estado = 'aprobada' and r.inicio <= hoy then
    raise exception 'Ya empezó: pide a tu jefe o a RH que la cancele';
  end if;
  update ausencias set estado = 'cancelada', resuelto_por = yo, resuelto_en = now() where id = p_id;
end $$;
revoke all on function public.cancelar_ausencia(bigint) from public, anon;
grant execute on function public.cancelar_ausencia(bigint) to authenticated;
