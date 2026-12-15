-- Precarga de jefes directos (dic 2026), acordada con Héctor (PMO) el 15-dic-2026.
-- Requiere antes: migration_2026_12_jefes_comprobantes.sql
-- Regla: cada quien con el coordinador de su área; los coordinadores y el área administrativa (Dirección / PMO) con Ulises.
-- Consultoría tiene dos coordinadores: Benjamín, Ricardo e Isabel con Ana María Valencia; Carlos, Karla y María José con Alberto Dávila.
-- Héctor (Commissioning) con Cinthia por ahora.
-- Solo llena a quien todavía no tiene jefe: no pisa lo que RH o un coordinador ya cambió. Se puede correr más de una vez.
-- Después se edita desde el Directorio.

update directorio d set jefe_email = v.jefe
  from (values
    -- Commissioning → Cinthia Cevallos
    ('amunoz@bioconstruccion.com.mx',    'ccevallos@bioconstruccion.com.mx'),
    ('bcarrillo@bioconstruccion.com.mx', 'ccevallos@bioconstruccion.com.mx'),
    ('jramirez@bioconstruccion.com.mx',  'ccevallos@bioconstruccion.com.mx'),
    ('hgonzalez@bioconstruccion.com.mx', 'ccevallos@bioconstruccion.com.mx'),
    -- Consultoría → Ana María Valencia
    ('bnieto@bioconstruccion.com.mx',    'avalencia@bioconstruccion.com.mx'),
    ('rgarcia@bioconstruccion.com.mx',   'avalencia@bioconstruccion.com.mx'),
    ('ireyes@bioconstruccion.com.mx',    'avalencia@bioconstruccion.com.mx'),
    -- Consultoría → Alberto Dávila
    ('cleon@bioconstruccion.com.mx',     'adavila@bioconstruccion.com.mx'),
    ('kmugica@bioconstruccion.com.mx',   'adavila@bioconstruccion.com.mx'),
    ('msanchez@bioconstruccion.com.mx',  'adavila@bioconstruccion.com.mx'),
    -- Modelación → Roberto Soto
    ('iheredia@bioconstruccion.com.mx',  'rsoto@bioconstruccion.com.mx'),
    ('erosete@bioconstruccion.com.mx',   'rsoto@bioconstruccion.com.mx'),
    ('mmendoza@bioconstruccion.com.mx',  'rsoto@bioconstruccion.com.mx'),
    ('oramirez@bioconstruccion.com.mx',  'rsoto@bioconstruccion.com.mx'),
    -- Coordinadores de área → Ulises Treviño
    ('ccevallos@bioconstruccion.com.mx', 'utrevino@bioconstruccion.com.mx'),
    ('adavila@bioconstruccion.com.mx',   'utrevino@bioconstruccion.com.mx'),
    ('avalencia@bioconstruccion.com.mx', 'utrevino@bioconstruccion.com.mx'),
    ('rsoto@bioconstruccion.com.mx',     'utrevino@bioconstruccion.com.mx'),
    -- Dirección / PMO (área administrativa) → Ulises Treviño
    ('ccastillo@bioconstruccion.com.mx', 'utrevino@bioconstruccion.com.mx'),
    ('rmellone@bioconstruccion.com.mx',  'utrevino@bioconstruccion.com.mx'),
    ('lfigueroa@bioconstruccion.com.mx', 'utrevino@bioconstruccion.com.mx'),
    ('mortiz@bioconstruccion.com.mx',    'utrevino@bioconstruccion.com.mx'),
    ('privera@bioconstruccion.com.mx',   'utrevino@bioconstruccion.com.mx'),
    ('atrejo@bioconstruccion.com.mx',    'utrevino@bioconstruccion.com.mx'),
    ('pmanagement@bioconstruccion.com.mx','utrevino@bioconstruccion.com.mx'),
    ('jgarza@bioconstruccion.com.mx',    'utrevino@bioconstruccion.com.mx')
  ) v(email, jefe)
 where d.email = v.email and d.jefe_email is null
   and exists (select 1 from directorio j where j.email = v.jefe);
-- Ulises Treviño no tiene jefe: sus ausencias las aprueba RH.
