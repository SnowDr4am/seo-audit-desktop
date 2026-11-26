pub mod artifacts;
mod worker;

use std::sync::Arc;

use artifacts::ExportRegistry;
use serde_json::Value;
use tauri::Manager;
use worker::{spawn_worker, stop_worker, watch_worker_bundle, WorkerBridge};

#[tauri::command]
async fn worker_request(
    bridge: tauri::State<'_, Arc<WorkerBridge>>,
    method: String,
    params: Value,
) -> Result<Value, String> {
    // Writing the report anywhere on disk is the user's decision, taken in a native save
    // dialog: `export_artifact` owns that call, so the generic bridge must not carry it.
    if method == "report.export" && params.get("destinationPath").is_some() {
        return Err("report.export destinationPath is not available over the worker bridge".into());
    }

    bridge.request(&method, params).await
}

#[tauri::command]
fn app_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::new(WorkerBridge::new()))
        .manage(ExportRegistry::default())
        .setup(|app| {
            let handle = app.handle().clone();
            if let Err(error) = spawn_worker(&handle) {
                eprintln!("worker did not start: {error}");
            }
            watch_worker_bundle(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            worker_request,
            app_data_dir,
            artifacts::audit_pdf_path,
            artifacts::export_artifact,
            artifacts::open_artifact,
        ])
        .build(tauri::generate_context!())
        .expect("error while running the desktop shell")
        .run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                stop_worker(handle);
            }
        });
}
