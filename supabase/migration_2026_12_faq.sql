-- Preguntas frecuentes de Ayuda (dic 2026): el bot sin IA busca aquí. Las editan coordinadores y RH desde Ayuda.
-- faq_consultas guarda cada pregunta que no encontró respuesta (o que "no sirvió") para ir agregando FAQs.
-- Se puede correr más de una vez (las FAQ de arranque se insertan solo si no existen; no pisa lo editado).

create table if not exists faq (
  id          bigint generated always as identity primary key,
  clave       text unique,
  categoria   text not null default 'General',
  pregunta    text not null check (length(trim(pregunta)) > 0),
  respuesta   text not null check (length(trim(respuesta)) > 0),
  palabras    text not null default '',
  liga        text,
  liga_texto  text,
  orden       integer not null default 1000,
  activo      boolean not null default true,
  actualizado_por text not null default public.my_email(),
  actualizado_en  timestamptz not null default now()
);
alter table faq enable row level security;
drop policy if exists "faq: todos la leen" on faq;
create policy "faq: todos la leen" on faq for select using (auth.uid() is not null);
drop policy if exists "faq: coordinadores y RH la editan" on faq;
create policy "faq: coordinadores y RH la editan" on faq for all
  using (public.is_coordinador() or public.es_admin_checador())
  with check (public.is_coordinador() or public.es_admin_checador());

create table if not exists faq_consultas (
  id        bigint generated always as identity primary key,
  pregunta  text not null,
  faq_id    bigint references faq(id) on delete set null,
  resultado text not null check (resultado in ('sin_respuesta', 'no_sirvio', 'sirvio', 'ticket')),
  email     text not null default public.my_email(),
  en        timestamptz not null default now()
);
alter table faq_consultas enable row level security;
drop policy if exists "faq_consultas: cualquiera registra la suya" on faq_consultas;
create policy "faq_consultas: cualquiera registra la suya" on faq_consultas for insert with check (email = public.my_email());
drop policy if exists "faq_consultas: coordinadores y RH las ven" on faq_consultas;
create policy "faq_consultas: coordinadores y RH las ven" on faq_consultas for select
  using (email = public.my_email() or public.is_coordinador() or public.es_admin_checador());

insert into faq (clave, categoria, pregunta, respuesta, palabras, liga, liga_texto, orden, actualizado_por) values
  ('chk-entrada', 'Checador', '¿Cómo checo mi entrada?', 'Entra a la BEApp: si te toca checar te sale una ventana con el botón «Checar entrada». También puedes ir a Checador › Hoy y presionar el botón verde. Se guarda la hora del servidor (y tu ubicación si la compartes).', 'checar checo entrada llegar llegue registrar asistencia reloj', '/checador', 'Ir al Checador', 0, 'migración'),
  ('chk-horario', 'Checador', '¿Cuál es el horario de BEA?', 'Entras entre las 8:00 y las 9:00. Comes de 13:45 a 15:00 y sales cuando completas 8 horas: si llegas a las 8:00 sales a las 17:15; si llegas más tarde, tu salida se recorre lo mismo. En Checador › Hoy ves «Tu salida hoy».', 'horario hora entrada salida salgo salir sales jornada flexible 8 9 tarde temprano a que hora', '/checador', 'Ver mi salida de hoy', 10, 'migración'),
  ('chk-comida', 'Checador', '¿Tengo que checar la comida?', 'Sí. Al día hay dos checadas: entrada en la mañana, salida a comer (alrededor de las 13:45), regreso a las 15:00 y salida final. Si solo checas una vez, el día queda como «No checó comida».', 'comida comer lunch dos checadas regreso salida 13:45 15:00', '/checador', 'Ir al Checador', 20, 'migración'),
  ('chk-obligatorio', 'Checador', '¿Por qué me sale una ventana que no me deja usar la app?', 'En día hábil, mientras no completes tus 8 horas, la BEApp te pide checar tu entrada antes de usarla. No sale en fines de semana, festivos, asuetos (24 y 31 de diciembre), si ya traes el checador corriendo o si tienes una ausencia aprobada. Si no vas a trabajar, usa «cerrar sesión».', 'ventana obligatoria no me deja popup bloquea checar entrada aviso', '/checador', 'Ir al Checador', 30, 'migración'),
  ('chk-salida-8h', 'Checador', 'Me salió «No has cumplido tus 8 horas» al checar mi salida', 'Es una advertencia: al checar tu salida final antes de completar 8 horas te dice cuánto te falta y a qué hora sales. Puedes seguir trabajando o salir de todos modos; el día queda con horas incompletas en tu registro y en el reporte de RH. Si tienes un permiso, pídelo en Vacaciones y permisos.', '8 horas advertencia salir antes salida temprana incompleto', '/checador', 'Ir al Checador', 40, 'migración'),
  ('chk-olvide', 'Checador', 'Se me olvidó checar, ¿cómo lo corrijo?', 'En Checador › Hoy, abre el día con «Ver el día o pedir corrección» (o el día en la semana) y pide la corrección con el motivo. La aprueba tu jefe directo; mientras tanto queda como pendiente. El registro original no se borra (lo pide la ley).', 'olvide olvido checar corregir correccion salida entrada error equivocado', '/checador', 'Ir al Checador', 50, 'migración'),
  ('chk-ubicacion', 'Checador', '¿Para qué piden mi ubicación?', 'Es opcional. Si la compartes, se guarda el punto donde checaste; lo ven tú, tu jefe directo y RH. Si no la das, puedes checar igual y queda «sin ubicación».', 'ubicacion gps geolocalizacion mapa privacidad', '/checador', 'Ir al Checador', 60, 'migración'),
  ('chk-retardo', 'Checador', '¿Cuándo es retardo?', 'Retardo es entrar después de las 9:00. Salir antes es checar tu salida antes de tu hora de salida sin haber juntado 8 horas.', 'retardo tarde llegue tarde tolerancia', '/checador?tab=perfil', 'Ver mi perfil', 70, 'migración'),
  ('aus-vacaciones', 'Vacaciones y permisos', '¿Cómo pido vacaciones?', 'En Checador › Vacaciones y permisos, elige el motivo (Vacaciones), las fechas y envía la solicitud. Le llega a tu jefe directo para aprobar; RH solo se entera. Ahí mismo ves tus días disponibles.', 'vacaciones pedir dias libres descanso solicitar', '/checador?tab=ausencias', 'Pedir vacaciones', 80, 'migración'),
  ('aus-saldo', 'Vacaciones y permisos', '¿Cuántos días de vacaciones me quedan?', 'En Checador › Vacaciones y permisos ves tu saldo: días disponibles, usados y los que están en trámite. Los días se calculan según la Ley Federal del Trabajo por tu antigüedad.', 'saldo dias disponibles quedan vacaciones cuantos', '/checador?tab=ausencias', 'Ver mi saldo', 90, 'migración'),
  ('aus-medico', 'Vacaciones y permisos', '¿Qué necesito para una incapacidad o falta médica?', 'Pídela en Vacaciones y permisos con el motivo correspondiente y sube el comprobante (incapacidad del IMSS, justificante o constancia de consulta). Sin documento no se puede enviar. Tu jefe lo revisa y aprueba.', 'incapacidad medico enfermo enfermedad imss justificante consulta doctor comprobante documento', '/checador?tab=ausencias', 'Pedir permiso', 100, 'migración'),
  ('aus-quien', 'Vacaciones y permisos', '¿Quién aprueba mis permisos?', 'Tu jefe directo (el que aparece en el Directorio). A los coordinadores y al área administrativa los aprueba Dirección. RH solo recibe el aviso.', 'quien aprueba jefe directo permiso autoriza', '/checador?tab=ausencias', 'Ver mis solicitudes', 110, 'migración'),
  ('aus-winter', 'Vacaciones y permisos', '¿Cómo elijo mi Winter o Summer break?', 'Cuando hay periodo por elegir te llega un aviso en la campana; ábrelo y elige tu opción en Vacaciones y permisos.', 'winter summer break invierno verano periodo elegir', '/checador?tab=ausencias', 'Elegir periodo', 120, 'migración'),
  ('trk-registrar', 'Track', '¿Cómo registro mis horas?', 'En Track › Registrar: escribe qué estás haciendo, elige el proyecto y el concepto o actividad, y presiona Iniciar. Al terminar, Detener. También puedes agregar tiempo a mano con «Manual» o arrastrando en el calendario.', 'registrar horas track cronometro tiempo iniciar detener manual', '/track', 'Ir a Track', 130, 'migración'),
  ('trk-meta', 'Track', '¿Cuántas horas tengo que registrar al día?', '7 h 30 por día hábil (37 h 30 a la semana). Los 15 minutos antes y después de la comida son receso y no se registran. Dentro de esas 7 h 30 van 15 minutos de «CT-00-04 Reporte diario».', 'cuantas horas al dia 7:30 7.5 semana 37 meta registrar', '/track', 'Ir a Track', 140, 'migración'),
  ('trk-reporte', 'Track', '¿Dónde registro el reporte diario?', 'Elige el proyecto (sugerido: 000-BEA) y en concepto o actividad elige «CT-00-04 Reporte diario». Son 15 minutos al día dentro de tus 7 h 30.', 'reporte diario 15 minutos ct-00-04 registrar', '/track', 'Ir a Track', 150, 'migración'),
  ('trk-tope', 'Track', 'Me salió «Este concepto ya no tiene horas»', 'El concepto llegó a su tope de horas. Puedes seguir registrando, pero tienes que escribir por qué; a tu coordinador le llega el aviso. Si vas a necesitar varias horas más, pídelas con «Pedir más horas».', 'tope sin horas concepto topado ya no tiene horas candado bloqueo', '/track', 'Ir a Track', 160, 'migración'),
  ('trk-mas-horas', 'Track', '¿Cómo pido más horas para un concepto?', 'En Track, al elegir un concepto que está en su tope (o casi), presiona «Pedir más horas», pon cuántas y para qué. Lo aprueba el coordinador del proyecto en Track › Horas extra.', 'pedir mas horas extra concepto solicitud aprobar', '/track?tab=solicitudes', 'Ver mis solicitudes', 170, 'migración'),
  ('trk-editar', 'Track', '¿Cómo corrijo o borro un registro de horas?', 'En Track › Registrar, abre el registro en el calendario o en la lista y cámbialo o bórralo.', 'editar corregir borrar registro horas track equivocado', '/track', 'Ir a Track', 180, 'migración'),
  ('cump-rojo', 'Cumplimiento', '¿Por qué me llegó un aviso en rojo de que no cumplí?', 'Cada día hábil se revisa el anterior: checador (8 horas con dos entradas y su salida) y Track (7 h 30 con 15 min de Reporte diario). Si algo faltó, te avisa en rojo y también a tu jefe directo. El detalle está en Checador › Cumplimiento.', 'rojo aviso no cumpli incumplimiento cumplimiento jefe enterado', '/checador?tab=cumplimiento', 'Ver mi cumplimiento', 190, 'migración'),
  ('est-crear', 'Estimaciones', '¿Cómo hago la estimación del mes?', 'En Estimaciones abre tu proyecto y entra a la estimación en borrador (si no hay, se crea). Pon el avance de cada concepto, revisa el periodo y, cuando cada área esté lista, envíala.', 'estimacion hacer crear mes borrador cobro avance', '/proyectos', 'Ir a Estimaciones', 200, 'migración'),
  ('est-enviar', 'Estimaciones', '¿Por qué no me deja enviar la estimación?', 'No se puede enviar una estimación de $0. Revisa que tenga conceptos con avance y que las áreas estén marcadas como listas. Si eres de otro proyecto, la ves en solo lectura.', 'no deja enviar estimacion bloqueada cero 0', '/proyectos', 'Ir a Estimaciones', 210, 'migración'),
  ('est-revertir', 'Estimaciones', '¿Cómo regreso una estimación enviada a borrador?', 'En el Historial del proyecto, en la estimación enviada, usa «↩ Revertir» para regresarla a borrador y poder editarla. Los acumulados se recalculan.', 'revertir regresar borrador enviada corregir estimacion historial', '/proyectos', 'Ir a Estimaciones', 220, 'migración'),
  ('est-hoja', 'Estimaciones', '¿Cómo saco la hoja o el Excel para el cliente?', 'Dentro de la estimación tienes la hoja RC-OP-11 para imprimir, el Excel BEA, la versión breve y, si el cliente tiene formato propio (TEC, STIVA, Nemesis, GAP), su formato.', 'hoja cliente excel pdf imprimir formato rc-op-11 descargar', '/proyectos', 'Ir a Estimaciones', 230, 'migración'),
  ('ady-aditiva', 'Estimaciones', '¿Cómo hago una aditiva?', 'En el proyecto entra a Aditivas › Nueva, llena alcance y monto y envíala. Cuando el cliente la acepta, se agrega sola al contrato como una disciplina nueva.', 'aditiva orden de cambio alcance extra contrato', '/proyectos', 'Ir a Estimaciones', 240, 'migración'),
  ('pry-agregar', 'Proyecciones', '¿Cómo proyecto lo que voy a cobrar?', 'En Proyecciones › Por mes usa «Agregar proyección»: elige proyecto, concepto, mes y monto. Se factura al mes siguiente.', 'proyectar proyeccion agregar cobrar mes', '/proyecciones', 'Ir a Proyecciones', 250, 'migración'),
  ('pry-congelada', 'Proyecciones', '¿Por qué ya no puedo cambiar la proyección de este mes?', 'Cada mes se congela el día 15 (o el siguiente día hábil). Desde ese día ya no se cambia; se guarda tal cual para comparar contra lo cobrado.', 'congelada congelado 15 no puedo cambiar proyeccion bloqueada', '/proyecciones', 'Ir a Proyecciones', 260, 'migración'),
  ('pry-nocobrado', 'Proyecciones', 'Me pide justificar un concepto que no se cobró', 'Si proyectaste un concepto y no se estimó en su mes, tienes que explicar por qué en Proyecciones › No cobrado. Tu jefe directo recibe el aviso. Cada mes se revisa desde el día 10 del mes siguiente.', 'no cobrado justificar justificacion proyectado no se cobro', '/proyecciones?tab=nocobrado', 'Justificar', 270, 'migración'),
  ('anu-mandar', 'Anuncios', '¿Cómo mando un anuncio?', 'Abre el sobre ✉ de arriba (Anuncios) y presiona «Redactar». Puedes mandarlo a todo BEA, a una o varias áreas o a personas. Quien lo manda ve quién ya lo leyó.', 'anuncio mandar enviar mensaje aviso comunicado todos area', '/anuncios', 'Ir a Anuncios', 280, 'migración'),
  ('hd-ticket', 'Ayuda', '¿Cómo pido ayuda a sistemas, RH o administración?', 'En Ayuda › Help Desk presiona «Pedir ayuda», elige a quién (BEApp y sistemas, RH, Administración u otro), describe el problema y adjunta una captura si quieres. Te avisan en la campana cuando respondan.', 'ticket help desk soporte ayuda sistemas rh administracion problema falla error', '/ayuda?tab=tickets', 'Abrir Help Desk', 290, 'migración'),
  ('acc-contrasena', 'Cuenta', 'Olvidé mi contraseña', 'En la pantalla de entrada usa «¿Olvidaste tu contraseña o es tu primera vez?» y te llega un correo para crear una nueva.', 'contraseña password olvide clave entrar acceso login', '/login', 'Ir a la entrada', 300, 'migración'),
  ('acc-seccion', 'Cuenta', 'No veo una sección que necesito', 'Cada quien ve solo las secciones de su puesto. Si necesitas otra, pídela por Help Desk (BEApp y sistemas) o a tu coordinador.', 'no veo seccion permiso acceso falta menu panel', '/ayuda?tab=tickets', 'Pedir acceso', 310, 'migración'),
  ('acc-tema', 'Cuenta', '¿Cómo cambio a modo oscuro o claro?', 'Con el botón ☾ / ☀ de la barra de arriba.', 'modo oscuro claro tema noche colores', '/', null, 320, 'migración'),
  ('ind-capturar', 'Indicadores', '¿Hasta cuándo se capturan los indicadores del mes?', 'Cada área tiene hasta el 5.º día hábil del mes siguiente a las 18:00 (Dirección puede moverlo). Al vencer, la presentación sale con las áreas que sí enviaron.', 'indicadores capturar cierre fecha limite enviar area rc-di-05', '/indicadores', 'Ir a Indicadores', 330, 'migración'),
  ('leed-v5', 'LEED v5', '¿Qué es la sección LEED v5?', 'Es la evaluación de los prerrequisitos de Integrative Process de LEED v5 por proyecto: resiliencia climática (IPp1), impacto humano (IPp2) y carbono (IPp3), con datos públicos llenados automáticamente.', 'leed v5 ipp1 ipp2 ipp3 resiliencia carbono impacto humano', '/leed-v5', 'Ir a LEED v5', 340, 'migración'),
  ('manual', 'Ayuda', '¿Dónde está el manual y los videos?', 'En Ayuda › Manual: cómo usar cada sección que tienes, con videos cortos.', 'manual videos tutorial como usar guia', '/ayuda?tab=manual', 'Abrir el manual', 350, 'migración')
on conflict (clave) do nothing;
