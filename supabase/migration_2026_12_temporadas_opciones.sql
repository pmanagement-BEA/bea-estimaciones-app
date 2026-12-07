-- Winter / Summer break en naranja y con opciones a elegir (dic 2026).
-- RH marca en el Calendario de BEA varios periodos con el mismo nombre (p. ej. 21–22 dic y 28–29 dic);
-- cada persona elige uno desde Vacaciones y permisos y se crea su solicitud (motivo Winter Break / Summer Break), que llega a Por aprobar.
-- No cambia tablas: solo el color de los motivos y se asegura de que existan y estén activos. Se puede correr más de una vez.
-- Requiere antes: migration_2026_11_ausencias_anuncios.sql y migration_2026_12_winter_summer.sql

insert into ausencia_motivos (nombre, con_saldo, color, orden) values
  ('Winter Break', false, '#F97316', 30),
  ('Summer Break', false, '#F97316', 30)
on conflict (nombre) do nothing;

update ausencia_motivos set color = '#F97316', activo = true where nombre in ('Winter Break', 'Summer Break');
