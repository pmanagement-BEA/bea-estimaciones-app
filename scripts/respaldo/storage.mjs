// Descarga todos los archivos de los buckets de Supabase Storage a una carpeta (para el respaldo nocturno).
// Uso (en GitHub Actions): SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/respaldo/storage.mjs <carpeta>
// Solo lee: no cambia ni borra nada.
import { createClient } from '@supabase/supabase-js'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const [, , destino = 'respaldo-storage'] = process.argv
const url = process.env.SUPABASE_URL
const llave = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !llave) { console.log('Sin SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY: se omiten los archivos.'); process.exit(0) }
const sb = createClient(url, llave, { auth: { persistSession: false } })

async function listar(bucket, prefijo = '') {
  const out = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefijo, { limit: 1000, offset })
    if (error) throw error
    for (const x of data || []) {
      const ruta = prefijo ? `${prefijo}/${x.name}` : x.name
      if (x.id == null) out.push(...await listar(bucket, ruta))   // carpeta
      else out.push(ruta)
    }
    if (!data || data.length < 1000) return out
  }
}

const { data: buckets, error } = await sb.storage.listBuckets()
if (error) throw error
let total = 0
for (const b of buckets) {
  const rutas = await listar(b.name)
  for (const r of rutas) {
    const { data, error: e } = await sb.storage.from(b.name).download(r)
    if (e) { console.error(`No se pudo bajar ${b.name}/${r}: ${e.message}`); continue }
    const archivo = join(destino, b.name, r)
    await mkdir(dirname(archivo), { recursive: true })
    await writeFile(archivo, Buffer.from(await data.arrayBuffer()))
    total++
  }
  console.log(`${b.name}: ${rutas.length} archivos`)
}
console.log(`Listo: ${total} archivos respaldados.`)
