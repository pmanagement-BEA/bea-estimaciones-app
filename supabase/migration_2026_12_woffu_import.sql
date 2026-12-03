-- Importar desde Woffu (dic 2026): saldos de vacaciones, solicitudes de ausencia y fechas de ingreso.
-- Requiere antes: migration_2026_11_ausencias_anuncios.sql y migration_2026_11_rh_vacaciones.sql
-- Se puede correr más de una vez. Importar el mismo export dos veces no duplica nada.
--
-- Cómo cuadran los números:
--   · El saldo de Woffu entra como el punto de partida de cada persona ("Woffu: saldo al <fecha del export>")
--     y reemplaza lo que se hubiera capturado a mano en la app para ese motivo.
--   · Las solicitudes que vienen de Woffu se guardan para el historial y el calendario, pero NO se restan del saldo
--     (Woffu ya las descontó). Lo que se pida en la app después sí se resta.
--   · "Asignar días por ley" ya no vuelve a sumar un año de antigüedad que el saldo de Woffu ya incluía.

alter table ausencias add column if not exists origen text not null default 'app';
alter table ausencias add column if not exists woffu_ref text;
create unique index if not exists ausencias_woffu_ref on ausencias(woffu_ref) where woffu_ref is not null;

alter table ausencia_asignaciones add column if not exists origen text not null default 'app';
alter table ausencia_asignaciones add column if not exists corte date;   -- fecha del export de Woffu

-- Saldo: asignados vigentes − (aprobadas + pendientes de la app). Lo importado de Woffu no se resta otra vez.
create or replace function public.saldo_ausencia(p_email text, p_motivo bigint)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(dias) from ausencia_asignaciones
                    where email = p_email and motivo_id = p_motivo
                      and (fin is null or fin >= (now() at time zone 'America/Monterrey')::date)), 0)
       - coalesce((select sum(dias - dias_sin_goce) from ausencias
                    where email = p_email and motivo_id = p_motivo and origen <> 'woffu'
                      and estado in ('aprobada', 'pendiente')), 0);
$$;
revoke all on function public.saldo_ausencia(text, bigint) from public, anon;

-- Días por ley: igual que antes, pero se salta el año que ya venía en el saldo de Woffu (corte >= aniversario).
create or replace function public.asignar_vacaciones_ley(p_email text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  yo text := public.my_email();
  hoy date := (now() at time zone 'America/Monterrey')::date;
  vac bigint;
  r record;
  anios int;
  aniv date;
  v_nota text;
  n int := 0;
begin
  if not public.es_admin_checador() then raise exception 'Solo los administradores asignan días'; end if;
  select id into vac from ausencia_motivos where nombre = 'Vacaciones';
  if vac is null then raise exception 'No existe el motivo Vacaciones'; end if;
  for r in select i.email, i.fecha_ingreso from rh_ingresos i
            join directorio d on lower(d.email) = i.email and d.activo
           where p_email is null or i.email = lower(p_email) loop
    anios := extract(year from age(hoy, r.fecha_ingreso))::int;
    continue when anios < 1;
    aniv := (r.fecha_ingreso + make_interval(years => anios))::date;
    v_nota := 'Por ley: año ' || anios;
    continue when exists (select 1 from ausencia_asignaciones where email = r.email and motivo_id = vac and nota = v_nota);
    continue when exists (select 1 from ausencia_asignaciones where email = r.email and motivo_id = vac and origen = 'woffu' and corte >= aniv);
    insert into ausencia_asignaciones (email, motivo_id, dias, inicio, fin, nota, creado_por)
    values (r.email, vac, public.dias_vacaciones_ley(anios), aniv, (aniv + interval '18 months')::date, v_nota, yo);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.asignar_vacaciones_ley(text) from public, anon;
grant execute on function public.asignar_vacaciones_ley(text) to authenticated;

-- Importar. Todo en una transacción: si algo falla, no se guarda nada.
--   p_saldos:      [{ email, motivo_id, disponibles }]
--   p_solicitudes: [{ email, motivo_id, inicio, fin, dias, estado, observaciones }]
--   p_ingresos:    [{ email, fecha }]
--   p_corte:       fecha del export (la de hoy si no se pone)
create or replace function public.importar_woffu(p_saldos jsonb default '[]', p_solicitudes jsonb default '[]',
                                                 p_ingresos jsonb default '[]', p_corte date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  yo    text := public.my_email();
  corte date := coalesce(p_corte, (now() at time zone 'America/Monterrey')::date);
  x     jsonb;
  em    text;
  mot   bigint;
  ini   date;
  fi    date;
  ref   text;
  est   text;
  n_s int := 0; n_a int := 0; n_i int := 0;
begin
  if not public.es_admin_checador() then raise exception 'Solo los administradores del checador importan de Woffu'; end if;

  -- Saldos: se reemplaza lo asignado de ese motivo por el saldo de Woffu
  for x in select * from jsonb_array_elements(coalesce(p_saldos, '[]')) loop
    em := lower(trim(x->>'email')); mot := (x->>'motivo_id')::bigint;
    continue when em is null or em = '' or mot is null or x->>'disponibles' is null;
    delete from ausencia_asignaciones where email = em and motivo_id = mot;
    insert into ausencia_asignaciones (email, motivo_id, dias, nota, creado_por, origen, corte)
    values (em, mot, (x->>'disponibles')::numeric, 'Woffu: saldo al ' || to_char(corte, 'DD/MM/YYYY'), yo, 'woffu', corte);
    n_s := n_s + 1;
  end loop;

  -- Solicitudes: una por persona, motivo y fechas (si se vuelve a importar, se actualiza)
  for x in select * from jsonb_array_elements(coalesce(p_solicitudes, '[]')) loop
    em := lower(trim(x->>'email')); mot := (x->>'motivo_id')::bigint;
    ini := (x->>'inicio')::date; fi := coalesce((x->>'fin')::date, ini);
    continue when em is null or em = '' or mot is null or ini is null or fi < ini;
    est := coalesce(nullif(x->>'estado', ''), 'aprobada');
    if est not in ('pendiente', 'aprobada', 'rechazada', 'cancelada') then est := 'aprobada'; end if;
    ref := em || '|' || mot || '|' || ini || '|' || fi;
    insert into ausencias (email, motivo_id, inicio, fin, dias, observaciones, estado, solicitado_por, solicitado_en,
                           resuelto_por, resuelto_en, origen, woffu_ref)
    values (em, mot, ini, fi,
            coalesce((x->>'dias')::numeric, public.dias_laborables(ini, fi)),
            left(coalesce(x->>'observaciones', ''), 300), est, 'Woffu', now(),
            case when est <> 'pendiente' then 'Woffu' end, case when est <> 'pendiente' then now() end,
            'woffu', ref)
    on conflict (woffu_ref) where woffu_ref is not null do update
      set dias = excluded.dias, estado = excluded.estado, observaciones = excluded.observaciones,
          resuelto_por = excluded.resuelto_por, resuelto_en = excluded.resuelto_en;
    n_a := n_a + 1;
  end loop;

  -- Fechas de ingreso
  for x in select * from jsonb_array_elements(coalesce(p_ingresos, '[]')) loop
    em := lower(trim(x->>'email'));
    continue when em is null or em = '' or x->>'fecha' is null;
    insert into rh_ingresos (email, fecha_ingreso, actualizado_por, actualizado_en)
    values (em, (x->>'fecha')::date, yo || ' (Woffu)', now())
    on conflict (email) do update set fecha_ingreso = excluded.fecha_ingreso, actualizado_por = excluded.actualizado_por, actualizado_en = now();
    n_i := n_i + 1;
  end loop;

  return jsonb_build_object('saldos', n_s, 'solicitudes', n_a, 'ingresos', n_i);
end $$;
revoke all on function public.importar_woffu(jsonb, jsonb, jsonb, date) from public, anon;
grant execute on function public.importar_woffu(jsonb, jsonb, jsonb, date) to authenticated;
