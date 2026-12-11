use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn save_backup_file(
    app: tauri::AppHandle,
    contents: String,
    file_name: String,
) -> Result<Option<String>, String> {
    let selected = app
        .dialog()
        .file()
        .set_title("Export Momentum backup")
        .set_file_name(file_name)
        .add_filter("JSON backup", &["json"])
        .blocking_save_file();

    let Some(selected) = selected else {
        return Ok(None);
    };

    let path = selected
        .into_path()
        .map_err(|error| format!("Could not resolve the selected backup path: {error}"))?;

    std::fs::write(&path, contents)
        .map_err(|error| format!("Could not write backup to {}: {error}", path.display()))?;

    Ok(Some(path.display().to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_backup_file])
        .run(tauri::generate_context!())
        .expect("error while running Momentum Tracker");
}
