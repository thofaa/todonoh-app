#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Manager, State};

const MAX_PACK_TITLE: usize = 60;
const MAX_ITEM_DESC: usize = 250;
const MAX_ITEM_DETAIL: usize = 4000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Pack {
    id: i64,
    title: String,
    count: i64,
    starred: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: i64,
    desc: String,
    checked: bool,
    detail: String,
    starred: bool,
}

fn db_err(error: rusqlite::Error) -> String {
    format!("database error: {error}")
}

/// Trim and validate user text before it reaches SQLite.
fn clean(value: &str, max_chars: usize, field: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("{field} cannot be empty."));
    }
    if value.chars().count() > max_chars {
        return Err(format!("{field} must be {max_chars} characters or fewer."));
    }
    Ok(value.to_string())
}

/// Add a column when opening a database created by an older version.
/// Table, column, and definition are always compile-time constants.
fn ensure_column(
    conn: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let exists: bool = conn
        .query_row(
            &format!(
                "SELECT EXISTS(
                     SELECT 1 FROM pragma_table_info('{table}') WHERE name = ?1
                 )"
            ),
            params![column],
            |row| row.get(0),
        )
        .map_err(db_err)?;
    if !exists {
        conn.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
            [],
        )
        .map_err(db_err)?;
    }
    Ok(())
}

struct Store {
    conn: Connection,
}

impl Store {
    fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(db_err)?;
        Self::from_conn(conn)
    }

    fn from_conn(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS todo_pack (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 title TEXT NOT NULL,
                 starred INTEGER NOT NULL DEFAULT 0,
                 created_at TEXT,
                 updated_at TEXT
             );
             CREATE TABLE IF NOT EXISTS todo_list (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 desc TEXT NOT NULL,
                 idpack INTEGER NOT NULL REFERENCES todo_pack(id) ON DELETE CASCADE,
                 checked INTEGER NOT NULL DEFAULT 0,
                 detail TEXT NOT NULL DEFAULT '',
                 starred INTEGER NOT NULL DEFAULT 0,
                 created_at TEXT,
                 updated_at TEXT
             );",
        )
        .map_err(db_err)?;

        // Existing databases from older versions do not have these columns.
        ensure_column(&conn, "todo_pack", "starred", "INTEGER NOT NULL DEFAULT 0")?;
        ensure_column(&conn, "todo_list", "detail", "TEXT NOT NULL DEFAULT ''")?;
        ensure_column(&conn, "todo_list", "starred", "INTEGER NOT NULL DEFAULT 0")?;

        Ok(Self { conn })
    }

    fn packs(&self) -> Result<Vec<Pack>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT p.id, p.title, p.starred,
                        (SELECT COUNT(*) FROM todo_list l WHERE l.idpack = p.id)
                 FROM todo_pack p
                 ORDER BY p.id",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Pack {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    starred: row.get(2)?,
                    count: row.get(3)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    fn add_pack(&self, title: &str) -> Result<Pack, String> {
        let title = clean(title, MAX_PACK_TITLE, "Pack name")?;
        self.conn
            .execute(
                "INSERT INTO todo_pack (title, created_at, updated_at)
                 VALUES (?1, datetime('now'), datetime('now'))",
                params![title],
            )
            .map_err(db_err)?;
        Ok(Pack {
            id: self.conn.last_insert_rowid(),
            title,
            count: 0,
            starred: false,
        })
    }

    fn set_pack_starred(&self, id: i64, starred: bool) -> Result<(), String> {
        let changed = self
            .conn
            .execute(
                "UPDATE todo_pack SET starred = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, starred],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That pack no longer exists.".to_string());
        }
        Ok(())
    }

    fn rename_pack(&self, id: i64, title: &str) -> Result<(), String> {
        let title = clean(title, MAX_PACK_TITLE, "Pack name")?;
        let changed = self
            .conn
            .execute(
                "UPDATE todo_pack SET title = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, title],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That pack no longer exists.".to_string());
        }
        Ok(())
    }

    fn delete_pack(&self, id: i64) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM todo_pack WHERE id = ?1", params![id])
            .map_err(db_err)?;
        Ok(())
    }

    fn items(&self, pack_id: i64) -> Result<Vec<Item>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, desc, checked, detail, starred
                 FROM todo_list WHERE idpack = ?1 ORDER BY id",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![pack_id], |row| {
                Ok(Item {
                    id: row.get(0)?,
                    desc: row.get(1)?,
                    checked: row.get(2)?,
                    detail: row.get(3)?,
                    starred: row.get(4)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(db_err)
    }

    fn add_item(&self, pack_id: i64, desc: &str) -> Result<Item, String> {
        let desc = clean(desc, MAX_ITEM_DESC, "Note")?;
        self.conn
            .execute(
                "INSERT INTO todo_list (desc, idpack, checked, created_at, updated_at)
                 VALUES (?1, ?2, 0, datetime('now'), datetime('now'))",
                params![desc, pack_id],
            )
            .map_err(|error| match error {
                rusqlite::Error::SqliteFailure(code, _)
                    if code.code == rusqlite::ErrorCode::ConstraintViolation =>
                {
                    "That pack no longer exists.".to_string()
                }
                other => db_err(other),
            })?;
        Ok(Item {
            id: self.conn.last_insert_rowid(),
            desc,
            checked: false,
            detail: String::new(),
            starred: false,
        })
    }

    fn set_item_starred(&self, id: i64, starred: bool) -> Result<(), String> {
        let changed = self
            .conn
            .execute(
                "UPDATE todo_list SET starred = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, starred],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That note no longer exists.".to_string());
        }
        Ok(())
    }

    fn set_item_detail(&self, id: i64, detail: &str) -> Result<(), String> {
        let detail = detail.trim();
        if detail.chars().count() > MAX_ITEM_DETAIL {
            return Err(format!(
                "Extra note must be {MAX_ITEM_DETAIL} characters or fewer."
            ));
        }
        let changed = self
            .conn
            .execute(
                "UPDATE todo_list SET detail = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, detail],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That note no longer exists.".to_string());
        }
        Ok(())
    }

    fn update_item_desc(&self, id: i64, desc: &str) -> Result<(), String> {
        let desc = clean(desc, MAX_ITEM_DESC, "Note")?;
        let changed = self
            .conn
            .execute(
                "UPDATE todo_list SET desc = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, desc],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That note no longer exists.".to_string());
        }
        Ok(())
    }

    fn set_item_checked(&self, id: i64, checked: bool) -> Result<(), String> {
        let changed = self
            .conn
            .execute(
                "UPDATE todo_list SET checked = ?2, updated_at = datetime('now') WHERE id = ?1",
                params![id, checked],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err("That note no longer exists.".to_string());
        }
        Ok(())
    }

    fn delete_item(&self, id: i64) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM todo_list WHERE id = ?1", params![id])
            .map_err(db_err)?;
        Ok(())
    }
}

struct Db(Mutex<Store>);

fn with_store<T>(
    db: &State<'_, Db>,
    action: impl FnOnce(&Store) -> Result<T, String>,
) -> Result<T, String> {
    let store = db
        .0
        .lock()
        .map_err(|_| "The database is busy, try again.".to_string())?;
    action(&store)
}

#[tauri::command]
fn list_packs(db: State<'_, Db>) -> Result<Vec<Pack>, String> {
    with_store(&db, Store::packs)
}

#[tauri::command]
fn list_items(db: State<'_, Db>, pack_id: i64) -> Result<Vec<Item>, String> {
    with_store(&db, |store| store.items(pack_id))
}

#[tauri::command]
fn add_pack(db: State<'_, Db>, title: String) -> Result<Pack, String> {
    with_store(&db, |store| store.add_pack(&title))
}

#[tauri::command]
fn rename_pack(db: State<'_, Db>, id: i64, title: String) -> Result<(), String> {
    with_store(&db, |store| store.rename_pack(id, &title))
}

#[tauri::command]
fn delete_pack(db: State<'_, Db>, id: i64) -> Result<(), String> {
    with_store(&db, |store| store.delete_pack(id))
}

#[tauri::command]
fn set_pack_starred(db: State<'_, Db>, id: i64, starred: bool) -> Result<(), String> {
    with_store(&db, |store| store.set_pack_starred(id, starred))
}

#[tauri::command]
fn add_item(db: State<'_, Db>, pack_id: i64, desc: String) -> Result<Item, String> {
    with_store(&db, |store| store.add_item(pack_id, &desc))
}

#[tauri::command]
fn update_item_desc(db: State<'_, Db>, id: i64, desc: String) -> Result<(), String> {
    with_store(&db, |store| store.update_item_desc(id, &desc))
}

#[tauri::command]
fn set_item_checked(db: State<'_, Db>, id: i64, checked: bool) -> Result<(), String> {
    with_store(&db, |store| store.set_item_checked(id, checked))
}

#[tauri::command]
fn set_item_detail(db: State<'_, Db>, id: i64, detail: String) -> Result<(), String> {
    with_store(&db, |store| store.set_item_detail(id, &detail))
}

#[tauri::command]
fn set_item_starred(db: State<'_, Db>, id: i64, starred: bool) -> Result<(), String> {
    with_store(&db, |store| store.set_item_starred(id, starred))
}

#[tauri::command]
fn delete_item(db: State<'_, Db>, id: i64) -> Result<(), String> {
    with_store(&db, |store| store.delete_item(id))
}

/// Open the app database, importing the old Laravel/FrankenPHP database once
/// so existing packs and notes survive the rewrite.
fn open_store(app: &tauri::AppHandle) -> Result<Store, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("cannot resolve data directory: {error}"))?;
    let db_dir = data_dir.join("database");
    std::fs::create_dir_all(&db_dir).map_err(|error| format!("cannot create data directory: {error}"))?;

    let db_path = db_dir.join("todonoh.sqlite");
    let legacy_path = db_dir.join("todo.sqlite");
    if !db_path.exists() && legacy_path.exists() {
        std::fs::copy(&legacy_path, &db_path)
            .map_err(|error| format!("cannot import existing notes: {error}"))?;
    }

    Store::open(&db_path)
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let store = open_store(app.handle()).map_err(std::io::Error::other)?;
            app.manage(Db(Mutex::new(store)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_packs,
            list_items,
            add_pack,
            rename_pack,
            delete_pack,
            set_pack_starred,
            add_item,
            update_item_desc,
            set_item_checked,
            set_item_detail,
            set_item_starred,
            delete_item
        ])
        .run(tauri::generate_context!())
        .expect("error while running TODONOH");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::from_conn(Connection::open_in_memory().expect("open in-memory database"))
            .expect("create schema")
    }

    #[test]
    fn pack_lifecycle() {
        let store = store();
        assert_eq!(store.packs().unwrap(), vec![]);

        let pack = store.add_pack("  Work  ").unwrap();
        assert_eq!(pack.title, "Work");
        assert_eq!(pack.count, 0);
        assert!(!pack.starred);
        assert_eq!(store.packs().unwrap(), vec![pack.clone()]);

        store.rename_pack(pack.id, "Deep work").unwrap();
        assert_eq!(store.packs().unwrap()[0].title, "Deep work");

        store.set_pack_starred(pack.id, true).unwrap();
        assert!(store.packs().unwrap()[0].starred);
        store.set_pack_starred(pack.id, false).unwrap();
        assert!(!store.packs().unwrap()[0].starred);

        store.delete_pack(pack.id).unwrap();
        assert!(store.packs().unwrap().is_empty());
    }

    #[test]
    fn item_lifecycle_and_count() {
        let store = store();
        let pack = store.add_pack("Inbox").unwrap();
        assert_eq!(store.items(pack.id).unwrap(), vec![]);

        let item = store.add_item(pack.id, "  buy milk  ").unwrap();
        assert_eq!(item.desc, "buy milk");
        assert_eq!(item.detail, "");
        assert!(!item.checked);
        assert!(!item.starred);
        assert_eq!(store.items(pack.id).unwrap(), vec![item.clone()]);
        assert_eq!(store.packs().unwrap()[0].count, 1);

        store.update_item_desc(item.id, "buy oat milk").unwrap();
        store.set_item_checked(item.id, true).unwrap();
        store
            .set_item_detail(item.id, "  get the barista one\ncheck the date  ")
            .unwrap();
        store.set_item_starred(item.id, true).unwrap();
        let saved = &store.items(pack.id).unwrap()[0];
        assert_eq!(saved.desc, "buy oat milk");
        assert!(saved.checked);
        assert_eq!(saved.detail, "get the barista one\ncheck the date");
        assert!(saved.starred);

        store.set_item_starred(item.id, false).unwrap();
        assert!(!store.items(pack.id).unwrap()[0].starred);

        store.set_item_detail(item.id, "   ").unwrap();
        assert_eq!(store.items(pack.id).unwrap()[0].detail, "");

        store.set_item_checked(item.id, false).unwrap();
        assert!(!store.items(pack.id).unwrap()[0].checked);

        store.delete_item(item.id).unwrap();
        assert!(store.items(pack.id).unwrap().is_empty());
        assert_eq!(store.packs().unwrap()[0].count, 0);
    }

    #[test]
    fn deleting_a_pack_deletes_its_notes() {
        let store = store();
        let pack = store.add_pack("Temp").unwrap();
        store.add_item(pack.id, "one").unwrap();
        store.add_item(pack.id, "two").unwrap();

        store.delete_pack(pack.id).unwrap();
        assert!(store.packs().unwrap().is_empty());
        assert!(store.items(pack.id).unwrap().is_empty());
    }

    #[test]
    fn items_stay_in_insertion_order() {
        let store = store();
        let pack = store.add_pack("Order").unwrap();
        for desc in ["first", "second", "third"] {
            store.add_item(pack.id, desc).unwrap();
        }
        let descs: Vec<_> = store
            .items(pack.id)
            .unwrap()
            .into_iter()
            .map(|item| item.desc)
            .collect();
        assert_eq!(descs, ["first", "second", "third"]);
    }

    #[test]
    fn validation_rejects_blank_and_overlong_text() {
        let store = store();
        assert!(store.add_pack("   ").is_err());
        assert!(store.add_pack(&"x".repeat(MAX_PACK_TITLE + 1)).is_err());
        assert!(store.add_pack(&"x".repeat(MAX_PACK_TITLE)).is_ok());

        let pack = store.add_pack("Limits").unwrap();
        assert!(store.add_item(pack.id, "\n\t ").is_err());
        assert!(store.add_item(pack.id, &"x".repeat(MAX_ITEM_DESC + 1)).is_err());
        let item = store
            .add_item(pack.id, &"x".repeat(MAX_ITEM_DESC))
            .unwrap();

        assert!(store
            .set_item_detail(item.id, &"x".repeat(MAX_ITEM_DETAIL + 1))
            .is_err());
        assert!(store
            .set_item_detail(item.id, &"x".repeat(MAX_ITEM_DETAIL))
            .is_ok());
        assert!(store.set_item_detail(item.id, "").is_ok());
    }

    #[test]
    fn migrates_old_tables_without_a_detail_column() {
        let conn = Connection::open_in_memory().expect("open in-memory database");
        conn.execute_batch(
            "CREATE TABLE todo_pack (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 title TEXT NOT NULL,
                 created_at TEXT,
                 updated_at TEXT
             );
             CREATE TABLE todo_list (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 desc TEXT NOT NULL,
                 idpack INTEGER NOT NULL REFERENCES todo_pack(id) ON DELETE CASCADE,
                 checked INTEGER NOT NULL DEFAULT 0,
                 created_at TEXT,
                 updated_at TEXT
             );
             INSERT INTO todo_pack (title) VALUES ('Old pack');
             INSERT INTO todo_list (desc, idpack) VALUES ('Old note', 1);",
        )
        .expect("create legacy schema");

        let store = Store::from_conn(conn).expect("migrate legacy schema");
        let pack = &store.packs().unwrap()[0];
        let item = &store.items(pack.id).unwrap()[0];
        assert_eq!(item.desc, "Old note");
        assert_eq!(item.detail, "");
        assert!(!pack.starred);
        assert!(!item.starred);

        store.set_pack_starred(pack.id, true).unwrap();
        store.set_item_detail(item.id, "new detail").unwrap();
        store.set_item_starred(item.id, true).unwrap();
        assert!(store.packs().unwrap()[0].starred);
        let saved = &store.items(pack.id).unwrap()[0];
        assert_eq!(saved.detail, "new detail");
        assert!(saved.starred);
    }

    #[test]
    fn stars_are_independent_per_row() {
        let store = store();
        let first = store.add_pack("First").unwrap();
        let second = store.add_pack("Second").unwrap();
        store.set_pack_starred(first.id, true).unwrap();

        let packs = store.packs().unwrap();
        assert!(packs[0].starred);
        assert!(!packs[1].starred);
        assert!(!second.starred);

        let one = store.add_item(first.id, "one").unwrap();
        let two = store.add_item(first.id, "two").unwrap();
        store.set_item_starred(two.id, true).unwrap();

        let items = store.items(first.id).unwrap();
        assert!(!items[0].starred);
        assert!(items[1].starred);
        assert!(!one.starred);
    }

    #[test]
    fn missing_rows_report_errors() {
        let store = store();
        assert!(store.rename_pack(404, "nope").is_err());
        assert!(store.set_pack_starred(404, true).is_err());
        assert!(store.set_item_starred(404, true).is_err());
        assert!(store.update_item_desc(404, "nope").is_err());
        assert!(store.set_item_checked(404, true).is_err());
        assert!(store.add_item(404, "nope").is_err());
    }

    #[test]
    fn notes_are_scoped_to_their_pack() {
        let store = store();
        let first = store.add_pack("First").unwrap();
        let second = store.add_pack("Second").unwrap();
        store.add_item(first.id, "first note").unwrap();
        store.add_item(second.id, "second note").unwrap();

        assert_eq!(store.items(first.id).unwrap()[0].desc, "first note");
        assert_eq!(store.items(second.id).unwrap()[0].desc, "second note");
        assert_eq!(store.packs().unwrap()[0].count, 1);
        assert_eq!(store.packs().unwrap()[1].count, 1);
    }
}
