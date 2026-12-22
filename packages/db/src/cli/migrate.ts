import { openDb } from '../client.ts';
import { defaultDbPath } from '../paths.ts';

const path = defaultDbPath();
const db = openDb({ path, migrate: true });
db.$client.close();
console.log(`✔ Migrations appliquées sur ${path}`);
