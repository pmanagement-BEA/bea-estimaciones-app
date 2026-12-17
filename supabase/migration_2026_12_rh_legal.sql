-- Sección RH y cumplimiento legal del registro de jornada (dic 2026). Reglas de la STPS publicadas en el DOF el
-- 16-dic-2026 (registro electrónico, LFT art. 132 fr. XXXIV) + LFT art. 804 + nueva LFPDPPP (2025).
--  1. Sección RH (bajo Tiempo): solo coordinadores, Dirección General y RH (admin del checador) → puede_ver_rh().
--     Les da LECTURA de checadas, ausencias y correcciones de todos; escribir sigue siendo de RH.
--  2. Datos del registro: CURP por persona (rh_datos_personales, privada) y datos del patrón (razón social, RFC,
--     registro patronal) en app_config.
--  3. Correcciones solo dentro de los 15 días siguientes al registro (después, solo RH las hace directo).
--  4. horas_semana(): horas checadas por persona y semana, para jornada máxima y tope de horas extra.
--  5. Aviso de privacidad con versiones y quién lo aceptó; constancias de capacitación; pendientes legales de RH.
-- Requiere antes: migration_2026_12_roles_unificados.sql y migration_2026_12_baul_checador.sql.
-- Se puede correr más de una vez.

-- 1. Quién ve RH
create or replace function public.puede_ver_rh() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_coordinador() or public.es_admin_checador() or public.es_direccion_general();
$$;
grant execute on function public.puede_ver_rh() to authenticated;

create or replace function public.puede_ver_baul() returns boolean
language sql stable security definer set search_path = public as $$ select public.puede_ver_rh(); $$;

do $$
declare t text;
begin
  foreach t in array array['checadas', 'checadas_ediciones', 'checadas_eventos', 'checadas_correcciones', 'ausencias', 'ausencia_asignaciones', 'rh_ingresos'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "%1$s: lectura de RH" on public.%1$I', t);
      execute format('create policy "%1$s: lectura de RH" on public.%1$I for select using (public.puede_ver_rh())', t);
    end if;
  end loop;
end $$;

create or replace function public.secciones_bea()
returns text[] language sql immutable as $$
  select array['proyectos', 'proyecciones', 'leed-v5', 'track', 'checador', 'rh', 'dashboard', 'indicadores', 'directorio', 'ayuda', 'reporte-cx', 'manual'];
$$;

create or replace function public.acceso_por_omision(p_email text, p_seccion text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_seccion in ('proyectos', 'proyecciones', 'leed-v5', 'track', 'checador', 'ayuda', 'manual') then true
    when d.email is null then false
    when p_seccion in ('dashboard', 'directorio') then d.rol_app = 'coordinador'
    when p_seccion = 'indicadores' then d.rol_app = 'coordinador' or coalesce(d.ve_desempeno, false)
    when p_seccion = 'rh' then d.rol_app = 'coordinador' or coalesce(d.admin_checador, false)
                               or coalesce(d.puesto, '') ~* '(direcci[oó]n general|director(a)? general|\mceo\M|\mdg\M)'
    when p_seccion = 'reporte-cx' then d.area = 'Commissioning' or d.rol_app = 'coordinador'
    else false
  end
  from (select 1) x left join directorio d on d.email = lower(p_email) and d.activo;
$$;
revoke all on function public.acceso_por_omision(text, text) from public, anon;

-- 2. CURP (dato personal: solo la persona y RH) y datos del patrón
create table if not exists rh_datos_personales (
  email           text primary key check (email = lower(email)),
  curp            text check (curp is null or curp ~ '^[A-Z]{4}[0-9]{6}[HMX][A-Z]{5}[A-Z0-9][0-9]$'),
  actualizado_por text not null default public.my_email(),
  actualizado_en  timestamptz not null default now()
);
alter table rh_datos_personales enable row level security;
drop policy if exists "rh_datos_personales: la propia y RH" on rh_datos_personales;
create policy "rh_datos_personales: la propia y RH" on rh_datos_personales for select using (email = public.my_email() or public.puede_ver_rh());
drop policy if exists "rh_datos_personales: RH o la propia la captura" on rh_datos_personales;
create policy "rh_datos_personales: RH o la propia la captura" on rh_datos_personales for all
  using (email = public.my_email() or public.puede_ver_rh()) with check (email = public.my_email() or public.puede_ver_rh());

insert into app_config (clave, valor, actualizado_por) values
  ('empresa_razon_social', '', 'migración'), ('empresa_rfc', '', 'migración'), ('empresa_registro_patronal', '', 'migración')
on conflict (clave) do nothing;
create or replace function public.guardar_dato_empresa(p_clave text, p_valor text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_ver_rh() then raise exception 'Solo RH, coordinadores y Dirección'; end if;
  if p_clave not in ('empresa_razon_social', 'empresa_rfc', 'empresa_registro_patronal') then raise exception 'Dato desconocido'; end if;
  update app_config set valor = trim(coalesce(p_valor, '')), actualizado_por = public.my_email(), actualizado_en = now() where clave = p_clave;
end $$;
revoke all on function public.guardar_dato_empresa(text, text) from public, anon;
grant execute on function public.guardar_dato_empresa(text, text) to authenticated;

-- 3. Correcciones dentro de 15 días (disposiciones STPS); después solo RH corrige directo
create or replace function public.correccion_15_dias() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.fecha < (now() at time zone 'America/Monterrey')::date - 15 and not public.es_admin_checador() then
    raise exception 'Solo se puede pedir corrección dentro de los 15 días siguientes al registro. Para un día anterior, pídeselo a RH.';
  end if;
  return new;
end $$;
drop trigger if exists correccion_15_dias on checadas_correcciones;
create trigger correccion_15_dias before insert on checadas_correcciones for each row execute function public.correccion_15_dias();

-- 4. Horas por persona y semana (lunes a domingo)
create or replace function public.horas_semana(p_desde date, p_hasta date)
returns table (email text, nombre text, jefe_email text, semana date, horas numeric, dias integer)
language sql stable security definer set search_path = public as $$
  select d.email, d.nombre, d.jefe_email, date_trunc('week', c.fecha)::date,
         round(sum(extract(epoch from (c.salida - c.entrada)) / 3600)::numeric, 2), count(distinct c.fecha)::int
    from checadas c join directorio d on d.email = c.email
   where c.fecha between p_desde and p_hasta and not c.borrada and c.salida is not null
     and (public.puede_ver_rh() or d.email = public.my_email() or lower(d.jefe_email) = public.my_email())
   group by d.email, d.nombre, d.jefe_email, date_trunc('week', c.fecha)
   order by 4 desc, 2;
$$;
revoke all on function public.horas_semana(date, date) from public, anon;
grant execute on function public.horas_semana(date, date) to authenticated;

-- 5a. Aviso de privacidad con versiones y aceptaciones
create table if not exists avisos_privacidad (
  version       integer primary key,
  titulo        text not null,
  texto         text not null,
  estado        text not null default 'borrador' check (estado in ('borrador', 'publicado', 'retirado')),
  publicado_en  timestamptz,
  publicado_por text,
  editado_por   text not null default public.my_email(),
  editado_en    timestamptz not null default now()
);
alter table avisos_privacidad enable row level security;
drop policy if exists "avisos_privacidad: todos ven el publicado, RH todo" on avisos_privacidad;
create policy "avisos_privacidad: todos ven el publicado, RH todo" on avisos_privacidad for select
  using (auth.uid() is not null and (estado = 'publicado' or public.puede_ver_rh()));
drop policy if exists "avisos_privacidad: RH lo edita" on avisos_privacidad;
create policy "avisos_privacidad: RH lo edita" on avisos_privacidad for all using (public.puede_ver_rh()) with check (public.puede_ver_rh());

create table if not exists avisos_privacidad_aceptados (
  version  integer not null references avisos_privacidad(version) on delete restrict,
  email    text not null default public.my_email(),
  en       timestamptz not null default now(),
  primary key (version, email)
);
alter table avisos_privacidad_aceptados enable row level security;
drop policy if exists "avisos_privacidad_aceptados: la propia y RH" on avisos_privacidad_aceptados;
create policy "avisos_privacidad_aceptados: la propia y RH" on avisos_privacidad_aceptados for select using (email = public.my_email() or public.puede_ver_rh());
drop policy if exists "avisos_privacidad_aceptados: cada quien acepta" on avisos_privacidad_aceptados;
create policy "avisos_privacidad_aceptados: cada quien acepta" on avisos_privacidad_aceptados for insert with check (email = public.my_email());

insert into avisos_privacidad (version, titulo, texto, estado, editado_por) values (1, 'Aviso de privacidad para el personal de BEA',
'BORRADOR PARA REVISIÓN DE RH Y DEL ABOGADO DE BEA. No publicar sin revisarlo.

Responsable: [Razón social de BEA], con domicilio en [domicilio], es responsable del tratamiento de tus datos personales.

Datos que tratamos: nombre, correo de trabajo, CURP, puesto, área, jefe directo; horas de entrada y salida, descansos, incidencias, vacaciones, permisos e incapacidades (con sus comprobantes); horas registradas por proyecto; y, solo si lo autorizas al checar, la ubicación aproximada y el dispositivo desde el que checas.

Finalidades necesarias: llevar el registro electrónico de la jornada que exige la Ley Federal del Trabajo (art. 132 fr. XXXIV) y las disposiciones de la STPS; calcular horas, horas extra, vacaciones y permisos; conservar y exhibir los controles de asistencia (art. 804); administrar proyectos y cobranza; cumplir obligaciones laborales y de seguridad social.

Finalidad voluntaria: registrar la ubicación al checar. Puedes no compartirla y checar igual.

Conservación: los registros de jornada se conservan durante la relación laboral y al menos un año después de que termine; no se pueden borrar ni modificar y se respaldan cifrados.

Quién los ve: tú, tu jefe directo, RH, coordinación y Dirección General, solo para estas finalidades. No se venden ni se usan para otros fines. Se entregan a la autoridad laboral cuando lo requiera.

Tus derechos: puedes acceder, rectificar, cancelar u oponerte al tratamiento (derechos ARCO) y revocar el consentimiento de la finalidad voluntaria, escribiendo a [correo de RH]. Te respondemos en los plazos de la ley.

Cambios: cualquier cambio a este aviso se publica en la BEApp y se te pide leerlo de nuevo.',
'borrador', 'migración') on conflict (version) do nothing;

-- 5b. Constancias de capacitación y pendientes legales de RH
create table if not exists rh_constancias (
  id             bigint generated always as identity primary key,
  email          text not null check (email = lower(email)),
  tipo           text not null default 'registro_jornada',
  fecha          date not null default (now() at time zone 'America/Monterrey')::date,
  nota           text not null default '',
  registrado_por text not null default public.my_email(),
  registrado_en  timestamptz not null default now(),
  unique (email, tipo)
);
alter table rh_constancias enable row level security;
drop policy if exists "rh_constancias: la propia y RH" on rh_constancias;
create policy "rh_constancias: la propia y RH" on rh_constancias for select using (email = public.my_email() or public.puede_ver_rh());
drop policy if exists "rh_constancias: RH las registra" on rh_constancias;
create policy "rh_constancias: RH las registra" on rh_constancias for all using (public.puede_ver_rh()) with check (public.puede_ver_rh());

create table if not exists rh_pendientes (
  clave           text primary key,
  titulo          text not null,
  detalle         text not null default '',
  orden           integer not null default 100,
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'en_proceso', 'listo')),
  nota            text not null default '',
  actualizado_por text not null default '',
  actualizado_en  timestamptz
);
alter table rh_pendientes enable row level security;
drop policy if exists "rh_pendientes: RH" on rh_pendientes;
create policy "rh_pendientes: RH" on rh_pendientes for all using (public.puede_ver_rh()) with check (public.puede_ver_rh());
insert into rh_pendientes (clave, titulo, detalle, orden) values
  ('datos_patron', 'Capturar los datos del patrón', 'Razón social, RFC y registro patronal de BEA (van en cada registro y expediente).', 10),
  ('curp', 'Capturar la CURP de todo el personal', 'El registro de jornada debe identificar a cada persona con nombre, CURP y puesto.', 20),
  ('aviso', 'Revisar y publicar el aviso de privacidad', 'Lo revisa el abogado; al publicarlo, la BEApp lo pide leer y aceptar a cada persona.', 30),
  ('contratos', 'Actualizar contratos individuales', 'Agregar la cláusula del registro electrónico de jornada, horario 8 a 9, comida y horas extra.', 40),
  ('reglamento', 'Reglamento interior o política de registro', 'Incluir: cómo se checa, correcciones dentro de 15 días, falla del sistema, horas extra con autorización.', 50),
  ('capacitacion', 'Capacitar y dejar constancia', 'Capacitar a todo el personal en checar, pedir correcciones y consultar su registro; registrar la constancia de cada quien.', 60),
  ('falla', 'Comunicar el protocolo de falla del sistema', 'Qué hacer si no hay internet o luz: anotar entrada y salida y capturarlas como corrección por falla del sistema dentro de 15 días.', 70)
on conflict (clave) do nothing;
