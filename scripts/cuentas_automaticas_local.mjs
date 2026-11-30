// ---------------------------------------------------------------------------
// cuentas_automaticas_local.mjs — la cuenta automática de la lista en la base local
//
// Uso, desde la raíz del producto, con la base local levantada:
//   node scripts/cuentas_automaticas_local.mjs
//
// POR QUÉ EXISTE. El backend entra a la base con cuentas automáticas (`backend/src/db/connection.js`).
// Las de cada Prestadora las crea la propia base al darla de alta, y guarda sus contraseñas en su
// caja de secretos. La única que no crea es la que sólo pide la lista, porque su contraseña vive
// en el servidor: sin ella el servidor no puede preguntar las demás. La base local nace sin esa
// cuenta, así que en la máquina de trabajo no correría ninguna tarea programada.
//
// QUÉ DEJA Y DÓNDE. Crea la cuenta de la lista si falta, y su contraseña va a
// `CONTRASENAS_DE_LAS_CUENTAS_AUTOMATICAS` de `backend/.env`, que el repositorio ignora. Se puede
// correr otra vez después de un `supabase db reset`: si la cuenta existe y su contraseña está, no
// hace nada.
//
// NINGÚN VALOR SE MUESTRA. Ni en la pantalla, ni como argumento de otro programa.
// ---------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENTORNO_DEL_BACKEND = join(RAIZ, 'backend', '.env');
const VARIABLE = 'CONTRASENAS_DE_LAS_CUENTAS_AUTOMATICAS';
const CUENTA = 'lista@cuentas-automaticas.invalid';
// El contenedor de la base local lleva el nombre del proyecto de `supabase/config.toml`.
const PROYECTO = readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8').match(/^project_id\s*=\s*"([^"]+)"/m)[1];
const CONTENEDOR = `supabase_db_${PROYECTO}`;

// La consulta entra por la entrada estándar, nunca como argumento.
const base = (texto) => execFileSync('docker', ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], {
  input: texto, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
}).trim();

const entorno = existsSync(ENTORNO_DEL_BACKEND) ? readFileSync(ENTORNO_DEL_BACKEND, 'utf8') : '';
const renglonAnterior = entorno.match(new RegExp(`^${VARIABLE}=(.*)$`, 'm'));
const anterior = renglonAnterior ? JSON.parse(renglonAnterior[1])[CUENTA] : null;
const existe = base(`select count(*) from auth.users where email = '${CUENTA}'`) === '1';

if (existe && anterior) {
  console.log('La cuenta automática de la lista ya estaba en la base local.');
} else {
  // Una cuenta que existe pero cuya contraseña se perdió se vuelve a crear con otra.
  if (existe) base(`delete from auth.users where email = '${CUENTA}'`);
  const contrasena = crypto.randomBytes(32).toString('base64url');
  base(`with u as (
      insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,recovery_token,email_change_token_new,email_change,email_change_token_current,phone_change,phone_change_token,reauthentication_token)
      values ('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','${CUENTA}',extensions.crypt('${contrasena}', extensions.gen_salt('bf', 10)),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','','','','','') returning id),
    i as (insert into auth.identities (id,user_id,provider_id,identity_data,provider,created_at,updated_at,last_sign_in_at)
      select gen_random_uuid(), id, id::text, jsonb_build_object('sub',id::text,'email','${CUENTA}','email_verified',true),'email',now(),now(),now() from u returning 1)
    insert into interno.cuentas_automaticas (id,prestadora_id,rol,trabajo)
      select id, null, 'trabajo_sin_persona', null from u`);

  // Sólo queda la de la lista: las de cada Prestadora las guarda la base.
  const renglon = `${VARIABLE}=${JSON.stringify({ [CUENTA]: contrasena })}`;
  writeFileSync(ENTORNO_DEL_BACKEND, renglonAnterior
    ? entorno.replace(renglonAnterior[0], renglon)
    : entorno + (entorno && !entorno.endsWith('\n') ? '\n' : '') + renglon + '\n');
  console.log('Cuenta automática de la lista creada en la base local.');
}
