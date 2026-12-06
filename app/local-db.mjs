import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
mkdirSync(new URL('data/',root),{recursive:true});
const sql=new DatabaseSync(fileURLToPath(new URL('data/weprint.sqlite',root)));
sql.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
for(const name of ['0000_low_jean_grey.sql','0001_nfc_store.sql']){
 if(sql.prepare('SELECT name FROM local_migrations WHERE name=?').get(name))continue;
 sql.exec('BEGIN');try{sql.exec(readFileSync(new URL('drizzle/'+name,root),'utf8'));sql.prepare('INSERT INTO local_migrations VALUES(?)').run(name);sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e;}
}
const db={prepare(query){const make=values=>({bind(...v){return make(v)},async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},execute(){return sql.prepare(query).run(...values)},async run(){return this.execute()}});return make([])},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s.execute());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
export const env={DB:db,OWNER_EMAIL:'owner@weprint.local'};
