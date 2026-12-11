-- LEED v5 (dic 2026): sedes de proyectos con varias ubicaciones (portafolios, varios aeropuertos, varias sucursales).
-- Cada sede tiene su propia evaluación (mismas columnas que leed_v5_evaluaciones). Solo aditiva; se puede correr más de una vez.

create table if not exists leed_v5_sedes (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references projects(id) on delete cascade,
  nombre          text not null default '',
  orden           integer not null default 0,
  direccion       text not null default '',
  lat             numeric(9,6),
  lon             numeric(9,6),
  municipio       text not null default '',
  estado          text not null default '',
  escenario       text not null default 'SSP2-4.5',
  horizonte       integer not null default 2050,
  automatico      jsonb not null default '{}'::jsonb,
  revision        jsonb not null default '{}'::jsonb,
  impacto         jsonb not null default '{}'::jsonb,
  carbono         jsonb not null default '{}'::jsonb,
  evaluado_at     timestamptz,
  actualizado_por text not null default '',
  updated_at      timestamptz not null default now()
);
create index if not exists leed_v5_sedes_proyecto on leed_v5_sedes(project_id, orden);

alter table leed_v5_sedes enable row level security;

drop policy if exists "leed_v5_sedes: ver" on leed_v5_sedes;
create policy "leed_v5_sedes: ver" on leed_v5_sedes for select using (auth.uid() is not null);
drop policy if exists "leed_v5_sedes: crear" on leed_v5_sedes;
create policy "leed_v5_sedes: crear" on leed_v5_sedes for insert with check (auth.uid() is not null);
drop policy if exists "leed_v5_sedes: cambiar" on leed_v5_sedes;
create policy "leed_v5_sedes: cambiar" on leed_v5_sedes for update using (auth.uid() is not null) with check (auth.uid() is not null);
drop policy if exists "leed_v5_sedes: borrar" on leed_v5_sedes;
create policy "leed_v5_sedes: borrar" on leed_v5_sedes for delete using (auth.uid() is not null);

drop trigger if exists leed_v5_sello on leed_v5_sedes;
create trigger leed_v5_sello before insert or update on leed_v5_sedes
  for each row execute function public.leed_v5_sello();
