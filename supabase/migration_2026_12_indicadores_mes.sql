-- Indicadores del mes (RC-DI-05), dic 2026.
-- La página /indicadores calcula sola lo que ya vive en la app (horas, proyecciones, estimaciones, aditivas,
-- directorio, ausencias). Esta tabla solo guarda lo que todavía se captura a mano:
--   clave = id del indicador        → valor (número) o texto (sí/no, notas cortas)
--   clave = 'meta:<id>'             → meta ajustada para ese mes (si no hay, se usa la meta por omisión)
--   clave = 'coment:<sección>'      → comentarios / temas clave de la sección
-- Solo la ven y la editan quienes ven Desempeño (public.ve_desempeno()). No toca ninguna tabla existente.
-- Se puede correr más de una vez.

create table if not exists indicadores_mes (
  mes             text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  clave           text not null check (length(clave) between 1 and 120),
  valor           numeric(16,4),
  texto           text not null default '',
  actualizado_por text not null default public.my_email(),
  updated_at      timestamptz not null default now(),
  primary key (mes, clave)
);

alter table indicadores_mes enable row level security;

drop policy if exists "indicadores_mes: ver" on indicadores_mes;
create policy "indicadores_mes: ver" on indicadores_mes
  for select using (public.ve_desempeno());

drop policy if exists "indicadores_mes: capturar" on indicadores_mes;
create policy "indicadores_mes: capturar" on indicadores_mes
  for insert with check (public.ve_desempeno());

drop policy if exists "indicadores_mes: corregir" on indicadores_mes;
create policy "indicadores_mes: corregir" on indicadores_mes
  for update using (public.ve_desempeno()) with check (public.ve_desempeno());

drop policy if exists "indicadores_mes: borrar" on indicadores_mes;
create policy "indicadores_mes: borrar" on indicadores_mes
  for delete using (public.ve_desempeno());

-- Quién y cuándo
create or replace function public.indicadores_mes_sello()
returns trigger language plpgsql set search_path = public as $$
begin
  new.actualizado_por := coalesce(public.my_email(), new.actualizado_por);
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists indicadores_mes_sello on indicadores_mes;
create trigger indicadores_mes_sello before insert or update on indicadores_mes
  for each row execute function public.indicadores_mes_sello();
