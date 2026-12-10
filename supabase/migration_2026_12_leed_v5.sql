-- LEED v5 (dic 2026): evaluaciones de los prerrequisitos del Proceso Integrador por proyecto
-- (IPp1 Evaluación de resiliencia climática, IPp2 Evaluación de impacto humano, IPp3 Evaluación de carbono).
-- La app junta datos públicos (NASA POWER, Banco Mundial CMIP6, USGS, OpenStreetMap) y aquí guarda
-- el resultado automático y lo que el equipo revisa o captura. Solo aditiva; se puede correr más de una vez.

create table if not exists leed_v5_evaluaciones (
  project_id      uuid primary key references projects(id) on delete cascade,
  direccion       text not null default '',
  lat             numeric(9,6),
  lon             numeric(9,6),
  municipio       text not null default '',
  estado          text not null default '',
  escenario       text not null default 'SSP2-4.5',
  horizonte       integer not null default 2050,
  automatico      jsonb not null default '{}'::jsonb,   -- lo que trajo la app (clima, sismos, proyecciones)
  revision        jsonb not null default '{}'::jsonb,   -- lo que el equipo ajusta: niveles, exposición, prioritarios, notas
  impacto         jsonb not null default '{}'::jsonb,   -- IPp2 por categoría
  carbono         jsonb not null default '{}'::jsonb,   -- IPp3: consumos y supuestos
  evaluado_at     timestamptz,
  actualizado_por text not null default '',
  updated_at      timestamptz not null default now()
);

alter table leed_v5_evaluaciones enable row level security;

-- La ve y la trabaja cualquier persona del equipo con sesión (es una herramienta técnica de proyecto)
drop policy if exists "leed_v5: ver" on leed_v5_evaluaciones;
create policy "leed_v5: ver" on leed_v5_evaluaciones for select using (auth.uid() is not null);
drop policy if exists "leed_v5: crear" on leed_v5_evaluaciones;
create policy "leed_v5: crear" on leed_v5_evaluaciones for insert with check (auth.uid() is not null);
drop policy if exists "leed_v5: cambiar" on leed_v5_evaluaciones;
create policy "leed_v5: cambiar" on leed_v5_evaluaciones for update using (auth.uid() is not null) with check (auth.uid() is not null);
drop policy if exists "leed_v5: borrar" on leed_v5_evaluaciones;
create policy "leed_v5: borrar" on leed_v5_evaluaciones for delete using (public.is_coordinador());

create or replace function public.leed_v5_sello()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.actualizado_por := coalesce(public.my_email(), new.actualizado_por);
  return new;
end $$;
drop trigger if exists leed_v5_sello on leed_v5_evaluaciones;
create trigger leed_v5_sello before insert or update on leed_v5_evaluaciones
  for each row execute function public.leed_v5_sello();
