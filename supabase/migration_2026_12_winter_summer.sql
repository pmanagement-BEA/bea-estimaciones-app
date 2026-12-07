-- Winter break y Summer break en el Calendario de BEA (dic 2026).
-- RH, PMO y Dirección (los administradores del checador) marcan los días; todos los ven en color
-- en su calendario de vacaciones y en el planificador, para planear alrededor de ellos.
-- Son días normales para el checador (no cambian las horas esperadas): si BEA cierra, márquenlos como Festivo.
-- Requiere antes: migration_2026_11_calendario_bea.sql. Se puede correr más de una vez.

alter table calendario_bea drop constraint if exists calendario_bea_tipo_check;
alter table calendario_bea add constraint calendario_bea_tipo_check
  check (tipo in ('festivo', 'evento', 'winter', 'summer'));
