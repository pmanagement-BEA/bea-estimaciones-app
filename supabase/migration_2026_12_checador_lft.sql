-- Checador conforme a la LFT (dic 2026): registro electrónico de jornada (art. 132 fr. XXXIV, obligatorio desde 2027).
-- Requiere antes: migration_2026_11_checador.sql, migration_2026_11_reporte_diario.sql y migration_2026_12_jefes_comprobantes.sql
-- 1. Bitácora de eventos que NO se puede cambiar ni borrar: cada entrada, salida o corrección queda con la hora del
--    servidor, quién la hizo, la ubicación (si la persona la permite), el dispositivo y un sello (hash) encadenado.
-- 2. La persona ya no edita sus días pasados: pide una corrección y la aprueba su jefe directo (o RH si no tiene jefe).
--    RH puede corregir el día de otra persona directo, siempre con motivo; todo queda en la bitácora.
-- 3. Aviso de privacidad del checador: cada quien lo acepta una vez y decide si comparte su ubicación al checar.
-- Se puede correr más de una vez. Solo aditiva: no borra datos.

create extension if not exists pgcrypto with schema extensions;

-- ── 1. Bitácora de eventos ───────────────────────────────────
create table if not exists checadas_eventos (
  id             bigint generated always as identity primary key,
  email          text not null check (email = lower(email)),
  momento        timestamptz not null default now(),   -- hora del servidor (en importados e históricos, la original)
  tipo           text not null check (tipo in ('entrada', 'salida', 'correccion')),
  origen         text not null default 'reloj' check (origen in ('reloj', 'correccion', 'rh', 'woffu', 'historico')),
  fecha          date,                                 -- día de trabajo al que corresponde
  checada_id     bigint,
  detalle        jsonb not null default '{}'::jsonb,   -- correcciones: antes, después y motivo
  lat            numeric(9,6),
  lon            numeric(9,6),
  precision_m    numeric(8,1),
  dispositivo    text not null default '',
  registrado_por text not null default '',
  registrado_en  timestamptz not null default now(),
  hash_anterior  text not null default '',
  hash           text not null default ''
);
create index if not exists checadas_eventos_email on checadas_eventos(email, momento);
create index if not exists checadas_eventos_fecha on checadas_eventos(fecha);

alter table checadas_eventos enable row level security;
drop policy if exists "checadas_eventos: la persona, su jefe y RH" on checadas_eventos;
create policy "checadas_eventos: la persona, su jefe y RH" on checadas_eventos for select
  using (auth.uid() is not null and (email = public.my_email() or public.es_admin_checador()
         or public.ve_reporte_diario() or public.es_jefe_de(email)));
-- Sin políticas de escritura: solo las funciones registran.

-- Sello encadenado por persona: cada evento guarda el hash del anterior. Si alguien alterara un renglón, la cadena no cuadra.
create or replace function public.checadas_eventos_sellar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('evento:' || new.email));
  if new.origen not in ('woffu', 'historico') then new.momento := now(); end if;
  new.registrado_en := now();
  new.registrado_por := coalesce(nullif(new.registrado_por, ''), public.my_email(), 'sistema');
  select hash into new.hash_anterior from checadas_eventos where email = new.email order by id desc limit 1;
  new.hash_anterior := coalesce(new.hash_anterior, '');
  new.hash := encode(extensions.digest(concat_ws('|', new.hash_anterior, new.email, new.momento, new.tipo, new.origen, new.fecha,
              new.checada_id, new.detalle::text, new.lat, new.lon, new.registrado_por, new.registrado_en), 'sha256'), 'hex');
  return new;
end $$;
drop trigger if exists checadas_eventos_sello on checadas_eventos;
create trigger checadas_eventos_sello before insert on checadas_eventos for each row execute function public.checadas_eventos_sellar();

-- Inmutable: nadie cambia ni borra la bitácora ni el historial de ediciones (ni desde el editor SQL)
create or replace function public.registro_inmutable()
returns trigger language plpgsql as $$
begin
  raise exception 'El registro de jornada no se puede modificar ni borrar (LFT art. 132 fr. XXXIV)';
end $$;
drop trigger if exists checadas_eventos_inmutable on checadas_eventos;
create trigger checadas_eventos_inmutable before update or delete on checadas_eventos for each row execute function public.registro_inmutable();
drop trigger if exists checadas_eventos_sin_truncate on checadas_eventos;
create trigger checadas_eventos_sin_truncate before truncate on checadas_eventos for each statement execute function public.registro_inmutable();
drop trigger if exists checadas_ediciones_inmutable on checadas_ediciones;
create trigger checadas_ediciones_inmutable before update or delete on checadas_ediciones for each row execute function public.registro_inmutable();

-- El jefe y el reporte diario también ven el historial de ediciones
drop policy if exists "checadas_ediciones: jefe y reporte diario" on checadas_ediciones;
create policy "checadas_ediciones: jefe y reporte diario" on checadas_ediciones for select
  using (public.ve_reporte_diario() or public.es_jefe_de(email));
drop policy if exists "checadas: jefe ve su equipo" on checadas;
create policy "checadas: jefe ve su equipo" on checadas for select using (public.es_jefe_de(email));

-- Histórico: las checadas que ya existían entran a la bitácora una sola vez (origen 'historico', con su hora original)
do $$
begin
  if not exists (select 1 from checadas_eventos) then
    insert into checadas_eventos (email, momento, tipo, origen, fecha, checada_id, registrado_por)
    select email, m, t, 'historico', fecha, id, 'sistema'
      from (select c.id, c.email, c.fecha, c.entrada as m, 'entrada' as t from checadas c where not c.borrada
            union all
            select c.id, c.email, c.fecha, c.salida, 'salida' from checadas c where not c.borrada and c.salida is not null) x
     order by email, m;
  end if;
end $$;

-- ── 2. Aviso de privacidad y ubicación ───────────────────────
create table if not exists checador_consentimiento (
  email       text primary key check (email = lower(email)),
  version     text not null,
  ubicacion   boolean not null default false,          -- acepta compartir su ubicación al checar
  aceptado_en timestamptz not null default now()
);
alter table checador_consentimiento enable row level security;
drop policy if exists "checador_consentimiento: el propio y RH" on checador_consentimiento;
create policy "checador_consentimiento: el propio y RH" on checador_consentimiento for select
  using (auth.uid() is not null and (email = public.my_email() or public.es_admin_checador()));
drop policy if exists "checador_consentimiento: guardar el propio" on checador_consentimiento;
create policy "checador_consentimiento: guardar el propio" on checador_consentimiento for insert
  with check (auth.uid() is not null and email = public.my_email());
drop policy if exists "checador_consentimiento: cambiar el propio" on checador_consentimiento;
create policy "checador_consentimiento: cambiar el propio" on checador_consentimiento for update
  using (email = public.my_email()) with check (email = public.my_email());

-- ── 3. Checar: ahora con ubicación y dispositivo, y deja el evento en la bitácora ──
drop function if exists public.checar(text);
create or replace function public.checar(p_nota text default '', p_lat numeric default null, p_lon numeric default null,
                                         p_precision numeric default null, p_dispositivo text default '')
returns checadas language plpgsql security definer set search_path = public as $$
declare
  yo  text := public.my_email();
  hoy date := (now() at time zone 'America/Monterrey')::date;
  r   checadas;
  tipo text;
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión para checar'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lon is null or p_lon not between -180 and 180) then
    raise exception 'Ubicación inválida';
  end if;
  perform pg_advisory_xact_lock(hashtext('checar:' || yo));   -- doble clic: no abre dos franjas
  select * into r from checadas where email = yo and fecha = hoy and salida is null and not borrada order by entrada desc limit 1;
  if found then
    update checadas set salida = greatest(now(), r.entrada + interval '1 second'),
           nota = case when coalesce(trim(p_nota), '') = '' then nota else trim(both from nota || ' ' || trim(p_nota)) end
     where id = r.id returning * into r;
    tipo := 'salida';
  else
    insert into checadas (email, fecha, nota) values (yo, hoy, coalesce(trim(p_nota), '')) returning * into r;
    tipo := 'entrada';
  end if;
  insert into checadas_eventos (email, tipo, origen, fecha, checada_id, lat, lon, precision_m, dispositivo, registrado_por)
  values (yo, tipo, 'reloj', hoy, r.id, round(p_lat, 6), round(p_lon, 6), round(p_precision, 1), left(coalesce(p_dispositivo, ''), 200), yo);
  return r;
end $$;
revoke all on function public.checar(text, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.checar(text, numeric, numeric, numeric, text) to authenticated;

-- ── 4. Correcciones ──────────────────────────────────────────
-- Revisa que las franjas de un día sean válidas (misma regla que antes). Uso interno.
create or replace function public.validar_tramos(p_fecha date, p_tramos jsonb)
returns void language plpgsql stable set search_path = public as $$
declare
  hoy date := (now() at time zone 'America/Monterrey')::date;
  n int := 0; total int; t jsonb; e timestamptz; s timestamptz; prev_s timestamptz := null;
begin
  if p_fecha is null or p_fecha > hoy then raise exception 'No se pueden corregir días futuros'; end if;
  if p_tramos is null or jsonb_typeof(p_tramos) <> 'array' then raise exception 'Franjas inválidas'; end if;
  total := jsonb_array_length(p_tramos);
  for t in select x from jsonb_array_elements(p_tramos) x order by (x->>'entrada')::timestamptz loop
    n := n + 1;
    e := (t->>'entrada')::timestamptz;
    s := nullif(t->>'salida', '')::timestamptz;
    if e is null then raise exception 'Falta la hora de entrada'; end if;
    if (e at time zone 'America/Monterrey')::date <> p_fecha then raise exception 'Cada entrada debe ser del mismo día que se corrige'; end if;
    if e > now() then raise exception 'Una entrada quedó en el futuro'; end if;
    if s is not null and s <= e then raise exception 'La salida debe ser después de la entrada'; end if;
    if s is not null and s > now() then raise exception 'Una salida quedó en el futuro'; end if;
    if s is not null and s - e > interval '24 hours' then raise exception 'Una franja no puede durar más de 24 horas'; end if;
    if s is null and (p_fecha <> hoy or n < total) then raise exception 'Solo la última franja de hoy puede quedar sin salida'; end if;
    if prev_s is not null and e < prev_s then raise exception 'Las franjas se enciman'; end if;
    prev_s := s;
  end loop;
end $$;

-- Franjas actuales de un día, como jsonb [{entrada, salida}]
create or replace function public.franjas_del_dia(p_email text, p_fecha date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('entrada', entrada, 'salida', salida) order by entrada), '[]'::jsonb)
    from checadas where email = p_email and fecha = p_fecha and not borrada;
$$;

-- Aplica una corrección (uso interno): cambia las franjas, guarda la edición y deja el evento en la bitácora.
create or replace function public.aplicar_correccion(p_email text, p_fecha date, p_tramos jsonb, p_motivo text, p_origen text)
returns void language plpgsql security definer set search_path = public as $$
declare
  yo text := public.my_email();
  antes jsonb; despues jsonb;
begin
  perform public.validar_tramos(p_fecha, p_tramos);
  perform pg_advisory_xact_lock(hashtext('checar:' || p_email));
  antes := public.franjas_del_dia(p_email, p_fecha);
  select coalesce(jsonb_agg(jsonb_build_object('entrada', (x->>'entrada')::timestamptz, 'salida', nullif(x->>'salida', '')::timestamptz)
                            order by (x->>'entrada')::timestamptz), '[]'::jsonb) into despues
    from jsonb_array_elements(p_tramos) x;
  if antes = despues then raise exception 'No cambiaste nada'; end if;

  update checadas c set borrada = true, editada = true
   where c.email = p_email and c.fecha = p_fecha and not c.borrada
     and not exists (select 1 from jsonb_array_elements(p_tramos) x
                      where (x->>'entrada')::timestamptz = c.entrada
                        and nullif(x->>'salida', '')::timestamptz is not distinct from c.salida);
  insert into checadas (email, fecha, entrada, salida, origen, editada)
  select p_email, p_fecha, (x->>'entrada')::timestamptz, nullif(x->>'salida', '')::timestamptz, 'manual', true
    from jsonb_array_elements(p_tramos) x
   where not exists (select 1 from checadas c
                      where c.email = p_email and c.fecha = p_fecha and not c.borrada
                        and c.entrada = (x->>'entrada')::timestamptz
                        and c.salida is not distinct from nullif(x->>'salida', '')::timestamptz);
  insert into checadas_ediciones (email, fecha, motivo, antes, despues, hecho_por)
  values (p_email, p_fecha, trim(p_motivo), antes, despues, yo);
  insert into checadas_eventos (email, tipo, origen, fecha, detalle, registrado_por)
  values (p_email, 'correccion', p_origen, p_fecha, jsonb_build_object('antes', antes, 'despues', despues, 'motivo', trim(p_motivo)), yo);
end $$;
revoke all on function public.aplicar_correccion(text, date, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.validar_tramos(date, jsonb) from public, anon;
revoke all on function public.franjas_del_dia(text, date) from public, anon, authenticated;

-- Editar un día directo: solo RH y solo el de otra persona (el propio se pide como corrección).
drop function if exists public.editar_dia(text, date, jsonb, text);
create or replace function public.editar_dia(p_email text, p_fecha date, p_tramos jsonb, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  yo    text := public.my_email();
  quien text := lower(trim(coalesce(p_email, '')));
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión para editar'; end if;
  if quien = yo then raise exception 'Tus propias checadas no se editan: pide una corrección y la aprueba tu jefe directo'; end if;
  if not public.es_admin_checador() then raise exception 'Solo RH corrige directo las checadas de otra persona'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la corrección'; end if;
  perform public.aplicar_correccion(quien, p_fecha, p_tramos, p_motivo, 'rh');
end $$;
revoke all on function public.editar_dia(text, date, jsonb, text) from public, anon;
grant execute on function public.editar_dia(text, date, jsonb, text) to authenticated;

create table if not exists checadas_correcciones (
  id            bigint generated always as identity primary key,
  email         text not null check (email = lower(email)),
  fecha         date not null,
  antes         jsonb not null,
  tramos        jsonb not null,                          -- [{entrada, salida}] como debe quedar
  motivo        text not null,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  solicitado_en timestamptz not null default now(),
  resuelto_por  text,
  resuelto_en   timestamptz,
  comentario    text not null default ''
);
create index if not exists checadas_correcciones_email on checadas_correcciones(email, fecha);
create unique index if not exists checadas_correcciones_una_pendiente on checadas_correcciones(email, fecha) where estado = 'pendiente';
alter table checadas_correcciones enable row level security;
drop policy if exists "checadas_correcciones: la persona, su jefe y RH" on checadas_correcciones;
create policy "checadas_correcciones: la persona, su jefe y RH" on checadas_correcciones for select
  using (auth.uid() is not null and (email = public.my_email() or public.es_admin_checador()
         or public.ve_reporte_diario() or public.es_jefe_de(email)));
-- Sin políticas de escritura: solo las funciones.

-- Pedir la corrección de un día propio
create or replace function public.solicitar_correccion(p_fecha date, p_tramos jsonb, p_motivo text)
returns checadas_correcciones language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); r checadas_correcciones; antes jsonb;
begin
  if auth.uid() is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la corrección'; end if;
  perform public.validar_tramos(p_fecha, p_tramos);
  antes := public.franjas_del_dia(yo, p_fecha);
  if antes = (select coalesce(jsonb_agg(jsonb_build_object('entrada', (x->>'entrada')::timestamptz, 'salida', nullif(x->>'salida', '')::timestamptz)
                                        order by (x->>'entrada')::timestamptz), '[]'::jsonb) from jsonb_array_elements(p_tramos) x) then
    raise exception 'No cambiaste nada';
  end if;
  if exists (select 1 from checadas_correcciones where email = yo and fecha = p_fecha and estado = 'pendiente') then
    raise exception 'Ya pediste una corrección de ese día: espera a que la resuelvan o cancélala';
  end if;
  insert into checadas_correcciones (email, fecha, antes, tramos, motivo)
  values (yo, p_fecha, antes, p_tramos, left(trim(p_motivo), 300)) returning * into r;
  return r;
end $$;

-- Aprobar o rechazar: el jefe directo (o RH si la persona no tiene jefe). Al aprobar se aplica.
create or replace function public.resolver_correccion(p_id bigint, p_aprobar boolean, p_comentario text default '')
returns void language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email(); r checadas_correcciones;
begin
  select * into r from checadas_correcciones where id = p_id for update;
  if not found then raise exception 'No existe la solicitud'; end if;
  if r.estado <> 'pendiente' then raise exception 'La solicitud ya está %', r.estado; end if;
  if r.email = yo then raise exception 'Tu propia corrección la aprueba tu jefe directo'; end if;
  if not public.aprueba_ausencias_de(r.email) then raise exception 'Esta corrección la aprueba el jefe directo de la persona'; end if;
  if not p_aprobar and coalesce(trim(p_comentario), '') = '' then raise exception 'Escribe por qué se rechaza'; end if;
  if p_aprobar then
    perform public.aplicar_correccion(r.email, r.fecha, r.tramos, r.motivo, 'correccion');
  end if;
  update checadas_correcciones set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
         resuelto_por = yo, resuelto_en = now(), comentario = left(coalesce(trim(p_comentario), ''), 300)
   where id = p_id;
end $$;

create or replace function public.cancelar_correccion(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare yo text := public.my_email();
begin
  update checadas_correcciones set estado = 'cancelada', resuelto_por = yo, resuelto_en = now()
   where id = p_id and email = yo and estado = 'pendiente';
  if not found then raise exception 'No hay una solicitud pendiente tuya con ese número'; end if;
end $$;

revoke all on function public.solicitar_correccion(date, jsonb, text) from public, anon;
grant execute on function public.solicitar_correccion(date, jsonb, text) to authenticated;
revoke all on function public.resolver_correccion(bigint, boolean, text) from public, anon;
grant execute on function public.resolver_correccion(bigint, boolean, text) to authenticated;
revoke all on function public.cancelar_correccion(bigint) from public, anon;
grant execute on function public.cancelar_correccion(bigint) to authenticated;
