-- Proyecciones no cobradas (dic 2026): un concepto proyectado para un mes que no se estimó (o se estimó menos)
-- en las estimaciones Enviadas de ese mes. Quien lo proyectó tiene que justificar por qué; su jefe directo se entera.
-- La comparación (proyectado contra estimado) la hace la app con las mismas fórmulas de la estimación;
-- aquí solo se guarda la justificación, con el monto proyectado y el estimado al momento de justificar.
-- Se revisan los meses desde app_config 'no_cobrado_desde', a partir del día 10 del mes siguiente.
-- Requiere antes: migration_2026_11_proyecciones.sql y migration_2026_12_solicitudes_horas.sql (app_config).
-- Se puede correr más de una vez.

insert into app_config (clave, valor, actualizado_por) values ('no_cobrado_desde', '2026-11', 'migración')
  on conflict (clave) do nothing;

create table if not exists proyecciones_justificaciones (
  proyeccion_id   uuid primary key references proyecciones(id) on delete cascade,
  project_id      uuid not null references projects(id) on delete cascade,
  mes             text not null,
  concept_id      uuid references concepts(id) on delete set null,
  proyectado      numeric(14,2) not null default 0,
  estimado        numeric(14,2) not null default 0,
  justificacion   text not null check (length(trim(justificacion)) >= 10),
  justificado_por text not null default public.my_email(),
  justificado_en  timestamptz not null default now()
);
create index if not exists proyecciones_justificaciones_mes on proyecciones_justificaciones(mes);

alter table proyecciones_justificaciones enable row level security;
drop policy if exists "proyecciones_justificaciones: las ve quien ve proyectos" on proyecciones_justificaciones;
create policy "proyecciones_justificaciones: las ve quien ve proyectos" on proyecciones_justificaciones
  for select using (public.puede_ver_proyectos());
-- Justifica quien la proyectó, o quien maneja el proyecto (dueño, coordinador, líder)
drop policy if exists "proyecciones_justificaciones: justifica quien proyectó" on proyecciones_justificaciones;
create policy "proyecciones_justificaciones: justifica quien proyectó" on proyecciones_justificaciones
  for insert with check (
    justificado_por = public.my_email()
    and exists (select 1 from proyecciones p where p.id = proyecciones_justificaciones.proyeccion_id and p.project_id = proyecciones_justificaciones.project_id
                and (lower(p.creado_por) = public.my_email() or public.can_manage_project(p.project_id)))
  );
drop policy if exists "proyecciones_justificaciones: corrige quien justificó" on proyecciones_justificaciones;
create policy "proyecciones_justificaciones: corrige quien justificó" on proyecciones_justificaciones
  for update using (justificado_por = public.my_email() or public.is_coordinador())
  with check (justificado_por = public.my_email() or public.is_coordinador());
