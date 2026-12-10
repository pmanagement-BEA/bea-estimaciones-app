-- Indicadores del mes (dic 2026): captura con check y envío por área, como una estimación.
-- Solo aditiva: agrega columnas a indicadores_mes y crea indicadores_envio. Se puede correr más de una vez.
-- Capturan y envían solo quienes ven Desempeño (coordinadores, área administrativa y Dirección: ve_desempeno()).
-- Reabrir un área ya enviada: solo Dirección General (puesto en el Directorio).

-- 1. Cada dato capturado lleva su palomita, su comentario/acción y su fecha límite
alter table indicadores_mes add column if not exists listo boolean not null default false;
alter table indicadores_mes add column if not exists comentario text not null default '';
alter table indicadores_mes add column if not exists fecha_limite date;

-- 2. ¿Es Dirección General? (mismo criterio que la app: puesto en el Directorio)
create or replace function public.es_direccion_general()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from directorio
                 where lower(email) = lower(public.my_email())
                   and puesto ~* '(direcci[oó]n general|director(a)? general|\mceo\M|\mdg\M)');
$$;

-- 3. Envío por área y mes (borrador → enviada)
create table if not exists indicadores_envio (
  mes          text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  area         text not null,
  estado       text not null default 'borrador' check (estado in ('borrador', 'enviada')),
  enviado_por  text not null default '',
  enviado_at   timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (mes, area)
);
alter table indicadores_envio enable row level security;

drop policy if exists "indicadores_envio: ver" on indicadores_envio;
create policy "indicadores_envio: ver" on indicadores_envio for select using (public.ve_desempeno());

drop policy if exists "indicadores_envio: crear" on indicadores_envio;
create policy "indicadores_envio: crear" on indicadores_envio for insert with check (public.ve_desempeno());

-- Una vez enviada, solo Dirección General la puede cambiar (reabrir)
drop policy if exists "indicadores_envio: cambiar" on indicadores_envio;
create policy "indicadores_envio: cambiar" on indicadores_envio for update
  using (public.ve_desempeno() and (estado = 'borrador' or public.es_direccion_general()))
  with check (public.ve_desempeno());

drop policy if exists "indicadores_envio: borrar" on indicadores_envio;
create policy "indicadores_envio: borrar" on indicadores_envio for delete using (public.es_direccion_general());

-- Quién y cuándo
create or replace function public.indicadores_envio_sello()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.estado = 'enviada' and (tg_op = 'INSERT' or old.estado is distinct from 'enviada') then
    new.enviado_por := coalesce(public.my_email(), '');
    new.enviado_at := now();
  end if;
  return new;
end $$;
drop trigger if exists indicadores_envio_sello on indicadores_envio;
create trigger indicadores_envio_sello before insert or update on indicadores_envio
  for each row execute function public.indicadores_envio_sello();
