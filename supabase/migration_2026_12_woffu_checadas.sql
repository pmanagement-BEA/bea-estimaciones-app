-- Importar el historial de checadas (fichajes) de Woffu (dic 2026).
-- Requiere antes: migration_2026_11_checador.sql y migration_2026_12_checador_lft.sql
-- RH sube el export de fichajes de Woffu; cada franja entra a checadas (origen 'woffu') y al registro de jornada
-- con su hora original. Si ese día la persona ya tiene checadas que se enciman, se omite (manda lo checado en la app).
-- Se puede correr más de una vez y la importación se puede repetir sin duplicar.

alter table checadas drop constraint if exists checadas_origen_check;
alter table checadas add constraint checadas_origen_check check (origen in ('reloj', 'manual', 'woffu'));

create or replace function public.importar_checadas_woffu(p_tramos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t jsonb; e timestamptz; s timestamptz; quien text; dia date; r checadas;
  ins int := 0; omit int := 0;
begin
  if not public.es_admin_checador() then raise exception 'Solo RH importa checadas'; end if;
  for t in select x from jsonb_array_elements(coalesce(p_tramos, '[]'::jsonb)) x loop
    quien := lower(trim(coalesce(t->>'email', '')));
    e := nullif(t->>'entrada', '')::timestamptz;
    s := nullif(t->>'salida', '')::timestamptz;
    dia := coalesce(nullif(t->>'fecha', '')::date, (e at time zone 'America/Monterrey')::date);
    if quien = '' or e is null or e > now() or (s is not null and (s <= e or s - e > interval '24 hours' or s > now()))
       or not exists (select 1 from directorio where email = quien) then
      omit := omit + 1; continue;
    end if;
    -- Ya existe o se encima con lo de la app: se omite
    if exists (select 1 from checadas c where c.email = quien and not c.borrada
                and c.entrada < coalesce(s, e + interval '1 minute') and coalesce(c.salida, c.entrada + interval '1 minute') > e) then
      omit := omit + 1; continue;
    end if;
    insert into checadas (email, fecha, entrada, salida, origen, nota) values (quien, dia, e, s, 'woffu', 'Importado de Woffu') returning * into r;
    insert into checadas_eventos (email, momento, tipo, origen, fecha, checada_id, registrado_por)
    values (quien, e, 'entrada', 'woffu', dia, r.id, public.my_email());
    if s is not null then
      insert into checadas_eventos (email, momento, tipo, origen, fecha, checada_id, registrado_por)
      values (quien, s, 'salida', 'woffu', dia, r.id, public.my_email());
    end if;
    ins := ins + 1;
  end loop;
  return jsonb_build_object('insertadas', ins, 'omitidas', omit);
end $$;
revoke all on function public.importar_checadas_woffu(jsonb) from public, anon;
grant execute on function public.importar_checadas_woffu(jsonb) to authenticated;

-- ── Indicador de cumplimiento del checador (RH) ──────────────
-- Checadas y ausencias aprobadas de un mes de todo el equipo, para quien ve Indicadores (sin abrirle las tablas).
create or replace function public.checador_del_mes(p_mes text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d1 date; d2 date;
begin
  if not (public.ve_desempeno() or public.es_admin_checador() or public.ve_reporte_diario()) then raise exception 'Sin permiso'; end if;
  d1 := (p_mes || '-01')::date;
  d2 := (d1 + interval '1 month' - interval '1 day')::date;
  return jsonb_build_object(
    'checadas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'fecha', fecha, 'entrada', entrada, 'salida', salida))
                            from checadas where not borrada and fecha between d1 and d2), '[]'::jsonb),
    'ausencias', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'motivo_id', motivo_id, 'inicio', inicio, 'fin', fin, 'estado', estado))
                            from ausencias where estado = 'aprobada' and inicio <= d2 and fin >= d1), '[]'::jsonb),
    'calendario', coalesce((select jsonb_agg(to_jsonb(c)) from calendario_bea c), '[]'::jsonb));
end $$;
revoke all on function public.checador_del_mes(text) from public, anon;
grant execute on function public.checador_del_mes(text) to authenticated;
