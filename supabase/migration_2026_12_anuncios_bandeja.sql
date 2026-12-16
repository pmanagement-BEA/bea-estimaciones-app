-- Bandeja de anuncios (dic 2026): como un correo interno. Cualquiera manda un anuncio a todos, a una o varias áreas
-- o a personas; cada quien ve los que le tocan (y los que mandó). Se guarda quién lo leyó y cada quien puede archivar.
-- Fijar arriba sigue siendo solo de RH (admin_checador). Quien manda un anuncio ve quién ya lo leyó.
-- Requiere antes: migration_2026_11_ausencias_anuncios.sql.
-- Se puede correr más de una vez.

alter table anuncios
  add column if not exists destino      text not null default 'todos' check (destino in ('todos', 'areas', 'personas')),
  add column if not exists para_areas   text[] not null default '{}',
  add column if not exists para_emails  text[] not null default '{}',
  add column if not exists responde_a   bigint references anuncios(id) on delete set null;

create or replace function public.mi_area() returns text
language sql stable security definer set search_path = public as $$
  select area from directorio where email = public.my_email();
$$;
grant execute on function public.mi_area() to authenticated;

/** ¿Este anuncio me toca? (lo mandé, es para todos, para mi área o para mí). RH ve todos. */
create or replace function public.me_toca_anuncio(a anuncios) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(a.autor_email) = public.my_email()
      or a.destino = 'todos'
      or (a.destino = 'areas' and public.mi_area() = any(a.para_areas))
      or (a.destino = 'personas' and public.my_email() = any(a.para_emails))
      or public.es_admin_checador();
$$;
grant execute on function public.me_toca_anuncio(anuncios) to authenticated;

drop policy if exists "anuncios: todos los ven" on anuncios;
drop policy if exists "anuncios: admin los publica" on anuncios;
drop policy if exists "anuncios: los ve a quien le tocan" on anuncios;
create policy "anuncios: los ve a quien le tocan" on anuncios for select
  using (auth.uid() is not null and public.me_toca_anuncio(anuncios));
drop policy if exists "anuncios: cualquiera manda" on anuncios;
create policy "anuncios: cualquiera manda" on anuncios for insert
  with check (auth.uid() is not null and lower(autor_email) = public.my_email() and (not fijado or public.es_admin_checador()));
drop policy if exists "anuncios: quien lo mandó o RH lo cambia" on anuncios;
create policy "anuncios: quien lo mandó o RH lo cambia" on anuncios for update
  using (lower(autor_email) = public.my_email() or public.es_admin_checador())
  with check ((lower(autor_email) = public.my_email() and not fijado) or public.es_admin_checador());
drop policy if exists "anuncios: quien lo mandó o RH lo borra" on anuncios;
create policy "anuncios: quien lo mandó o RH lo borra" on anuncios for delete
  using (lower(autor_email) = public.my_email() or public.es_admin_checador());

-- Quién leyó: lo propio, RH todo, y quien mandó el anuncio ve quién ya leyó el suyo
drop policy if exists "anuncios_vistos: los propios, admin todos" on anuncios_vistos;
drop policy if exists "anuncios_vistos: propios, del autor y RH" on anuncios_vistos;
create policy "anuncios_vistos: propios, del autor y RH" on anuncios_vistos for select
  using (auth.uid() is not null and (email = public.my_email() or public.es_admin_checador()
         or exists (select 1 from anuncios a where a.id = anuncio_id and lower(a.autor_email) = public.my_email())));

create table if not exists anuncios_archivados (
  anuncio_id    bigint not null references anuncios(id) on delete cascade,
  email         text not null default public.my_email(),
  archivado_en  timestamptz not null default now(),
  primary key (anuncio_id, email)
);
alter table anuncios_archivados enable row level security;
drop policy if exists "anuncios_archivados: los propios" on anuncios_archivados;
create policy "anuncios_archivados: los propios" on anuncios_archivados for all
  using (email = public.my_email()) with check (email = public.my_email());
