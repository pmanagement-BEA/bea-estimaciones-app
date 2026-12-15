-- Help Desk de BEA (dic 2026): cualquiera levanta un ticket a BEApp/sistemas, RH, Administración u Otro;
-- lo atiende quien tenga esa categoría marcada en el Directorio (directorio.atiende_helpdesk).
-- Si nadie atiende una categoría, la ven los coordinadores. Cada quien ve sus tickets; quien atiende ve los de su categoría.
-- Requiere antes: migration_2026_11_directorio.sql
-- Se puede correr más de una vez. Solo aditiva.

alter table directorio add column if not exists atiende_helpdesk text[] not null default '{}';

create table if not exists tickets (
  id             bigint generated always as identity primary key,
  titulo         text not null check (length(trim(titulo)) > 0),
  descripcion    text not null default '',
  categoria      text not null check (categoria in ('BEApp', 'RH', 'Administración', 'Otro')),
  prioridad      text not null default 'normal' check (prioridad in ('baja', 'normal', 'alta', 'urgente')),
  estado         text not null default 'abierto' check (estado in ('abierto', 'en_proceso', 'resuelto', 'cerrado')),
  creado_por     text not null default public.my_email(),
  asignado_a     text,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  resuelto_en    timestamptz
);
create index if not exists tickets_estado on tickets(estado, categoria);
create index if not exists tickets_creado_por on tickets(creado_por);

create table if not exists ticket_mensajes (
  id        bigint generated always as identity primary key,
  ticket_id bigint not null references tickets(id) on delete cascade,
  autor     text not null default public.my_email(),
  texto     text not null default '',
  adjunto   text,                       -- ruta en el bucket helpdesk
  creado_en timestamptz not null default now()
);
create index if not exists ticket_mensajes_ticket on ticket_mensajes(ticket_id, creado_en);

-- ¿Atiendo esta categoría? (la tengo marcada, o nadie la atiende y soy coordinador)
create or replace function public.atiende_ticket(p_categoria text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from directorio where email = public.my_email() and activo and p_categoria = any(atiende_helpdesk))
      or (public.is_coordinador() and not exists (select 1 from directorio where activo and p_categoria = any(atiende_helpdesk)));
$$;
create or replace function public.ve_ticket(p_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tickets t where t.id = p_id
                  and (t.creado_por = public.my_email() or t.asignado_a = public.my_email() or public.atiende_ticket(t.categoria)));
$$;
revoke all on function public.atiende_ticket(text) from public, anon;
grant execute on function public.atiende_ticket(text) to authenticated;
revoke all on function public.ve_ticket(bigint) from public, anon;
grant execute on function public.ve_ticket(bigint) to authenticated;

alter table tickets enable row level security;
drop policy if exists "tickets: los míos y los que atiendo" on tickets;
create policy "tickets: los míos y los que atiendo" on tickets for select
  using (auth.uid() is not null and (creado_por = public.my_email() or asignado_a = public.my_email() or public.atiende_ticket(categoria)));
drop policy if exists "tickets: cualquiera levanta" on tickets;
create policy "tickets: cualquiera levanta" on tickets for insert
  with check (auth.uid() is not null and creado_por = public.my_email() and estado = 'abierto');
drop policy if exists "tickets: quien lo levantó o lo atiende" on tickets;
create policy "tickets: quien lo levantó o lo atiende" on tickets for update
  using (creado_por = public.my_email() or asignado_a = public.my_email() or public.atiende_ticket(categoria))
  with check (creado_por = public.my_email() or asignado_a = public.my_email() or public.atiende_ticket(categoria));

alter table ticket_mensajes enable row level security;
drop policy if exists "ticket_mensajes: del ticket que veo" on ticket_mensajes;
create policy "ticket_mensajes: del ticket que veo" on ticket_mensajes for select using (public.ve_ticket(ticket_id));
drop policy if exists "ticket_mensajes: escribir en el ticket que veo" on ticket_mensajes;
create policy "ticket_mensajes: escribir en el ticket que veo" on ticket_mensajes for insert
  with check (autor = public.my_email() and public.ve_ticket(ticket_id));

-- Fechas automáticas: actualizado_en con cada mensaje y cambio; resuelto_en al resolver
create or replace function public.tickets_sello()
returns trigger language plpgsql as $$
begin
  new.actualizado_en := now();
  if new.estado in ('resuelto', 'cerrado') and (old.estado is null or old.estado not in ('resuelto', 'cerrado')) then new.resuelto_en := now(); end if;
  if new.estado in ('abierto', 'en_proceso') then new.resuelto_en := null; end if;
  return new;
end $$;
drop trigger if exists tickets_sello on tickets;
create trigger tickets_sello before update on tickets for each row execute function public.tickets_sello();

create or replace function public.ticket_mensaje_toca()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update tickets set actualizado_en = now() where id = new.ticket_id;
  return new;
end $$;
drop trigger if exists ticket_mensajes_toca on ticket_mensajes;
create trigger ticket_mensajes_toca after insert on ticket_mensajes for each row execute function public.ticket_mensaje_toca();

-- Adjuntos: bucket privado helpdesk/<ticket_id>/<archivo>
insert into storage.buckets (id, name, public) values ('helpdesk', 'helpdesk', false) on conflict (id) do nothing;
drop policy if exists "helpdesk: leer" on storage.objects;
create policy "helpdesk: leer" on storage.objects for select
  using (bucket_id = 'helpdesk' and (storage.foldername(name))[1] ~ '^[0-9]+$' and public.ve_ticket(((storage.foldername(name))[1])::bigint));
drop policy if exists "helpdesk: subir" on storage.objects;
create policy "helpdesk: subir" on storage.objects for insert
  with check (bucket_id = 'helpdesk' and (storage.foldername(name))[1] ~ '^[0-9]+$' and public.ve_ticket(((storage.foldername(name))[1])::bigint));
