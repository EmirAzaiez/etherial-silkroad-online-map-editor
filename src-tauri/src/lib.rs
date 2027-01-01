use tauri_plugin_fs::FsExt;

/// Widen the filesystem scope to a folder the user just picked.
///
/// The picker hands back a path the static capability scope knows nothing
/// about, so every later read/write would be denied. The frontend calls this
/// once per picked root (see src/shims/fs-tauri.ts).
#[tauri::command]
fn allow_dir(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let scope = app.fs_scope();
    scope.allow_directory(&path, true).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![allow_dir]);

    // The updater checks the signed manifest published by CI; see
    // plugins.updater in tauri.conf.json.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .run(tauri::generate_context!())
        .expect("error while running the Ethereal Map Editor");
}
