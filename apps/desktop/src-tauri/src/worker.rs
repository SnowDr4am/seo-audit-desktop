use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use tokio::sync::{oneshot, Mutex};

/// Rust never parses audit payloads — it moves NDJSON lines between the window and the
/// Node worker and nothing else (ADR-0003).
pub struct WorkerBridge {
    child: StdMutex<Option<CommandChild>>,
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, Value>>>>>,
    next_id: AtomicU64,
    /// Incremented on every (re)spawn: an event loop whose generation is stale belongs to a
    /// process we killed on purpose, so it must not report the exit as a worker crash.
    generation: AtomicU64,
}

impl WorkerBridge {
    pub fn new() -> Self {
        Self {
            child: StdMutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU64::new(1),
            generation: AtomicU64::new(0),
        }
    }

    /// Writes one NDJSON line to the worker's stdin.
    fn write_line(&self, line: &str) -> Result<(), String> {
        let mut guard = self.child.lock().unwrap();
        let child = guard
            .as_mut()
            .ok_or_else(|| "worker is not running".to_string())?;
        child
            .write(line.as_bytes())
            .map_err(|error| format!("cannot write to worker: {error}"))
    }

    pub async fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed).to_string();
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id.clone(), tx);

        let line = format!(
            "{}\n",
            json!({ "id": id, "method": method, "params": params })
        );

        self.write_line(&line)?;

        match rx.await {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => Err(error.to_string()),
            Err(_) => Err("worker closed the connection".to_string()),
        }
    }
}

fn worker_entrypoint<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    // Dev runs the freshly built bundle from the workspace; a packaged app reads it from
    // its own resource directory. Neither path is baked into the binary.
    if let Some(explicit) = dev_bundle_path() {
        return Ok(explicit);
    }

    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|error| format!("cannot resolve the resource directory: {error}"))?;

    let entrypoint = resource_dir.join("worker").join("worker.cjs");
    if !entrypoint.exists() {
        return Err(format!(
            "worker resource is missing at {}. Run `make prepare` and start the app again.",
            entrypoint.display()
        ));
    }

    Ok(entrypoint)
}

/// `scripts/dev.mjs` points the shell at the freshly built bundle in the workspace. A release
/// binary resolves its worker from its own resources and nowhere else: honouring the variable
/// there would let anything that can set the app's environment choose the code it runs.
#[cfg(debug_assertions)]
fn dev_bundle_path() -> Option<PathBuf> {
    match std::env::var("SCANNER_WORKER_JS") {
        Ok(value) if !value.is_empty() => Some(PathBuf::from(value)),
        _ => None,
    }
}

#[cfg(not(debug_assertions))]
fn dev_bundle_path() -> Option<PathBuf> {
    None
}

pub fn spawn_worker<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let entrypoint = worker_entrypoint(app)?;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("cannot resolve the data directory: {error}"))?;
    let result_dir = std::env::var("SCANNER_RESULT_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default().join("result"));

    // `externalBin` declares `binaries/node`, but Tauri copies the binary next to the
    // executable under its bare name — the sidecar is addressed as `node`, not by that path.
    let (mut rx, child) = app
        .shell()
        .sidecar("node")
        .map_err(|error| format!("sidecar is not configured: {error}"))?
        .args([
            entrypoint.to_string_lossy().to_string(),
            "--data-dir".to_string(),
            data_dir.to_string_lossy().to_string(),
            "--result-dir".to_string(),
            result_dir.to_string_lossy().to_string(),
        ])
        .spawn()
        .map_err(|error| {
            format!("cannot start the worker: {error}. Run `make prepare` and start the app again.")
        })?;

    let bridge = app.state::<Arc<WorkerBridge>>().inner().clone();
    let pending = bridge.pending.clone();
    let app_handle = app.clone();

    let generation = bridge.generation.fetch_add(1, Ordering::SeqCst) + 1;
    *bridge.child.lock().unwrap() = Some(child);

    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes).to_string();
                    for chunk in line.split('\n') {
                        let trimmed = chunk.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        let Ok(message) = serde_json::from_str::<Value>(trimmed) else {
                            continue;
                        };

                        if let Some(id) = message.get("id").and_then(Value::as_str) {
                            if let Some(sender) = pending.lock().await.remove(id) {
                                let payload = if message.get("ok").and_then(Value::as_bool)
                                    == Some(true)
                                {
                                    Ok(message.get("result").cloned().unwrap_or(Value::Null))
                                } else {
                                    Err(message.get("error").cloned().unwrap_or(Value::Null))
                                };
                                let _ = sender.send(payload);
                            }
                        } else if let Some(name) = message.get("event").and_then(Value::as_str) {
                            let payload = message.get("payload").cloned().unwrap_or(Value::Null);
                            // Tauri rejects an event name that is not alphanumeric, `-`, `/`,
                            // `:` or `_`. Swallowing that error once cost the running screen
                            // every progress update it was supposed to show.
                            if let Err(error) = app_handle.emit(name, payload) {
                                eprintln!("worker event {name} was not delivered: {error}");
                            }
                        }
                    }
                }
                CommandEvent::Stderr(bytes) => {
                    eprint!("{}", String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Terminated(status) => {
                    if bridge.generation.load(Ordering::SeqCst) == generation {
                        let _ = app_handle.emit("worker:terminated", json!({ "code": status.code }));
                    }
                    break;
                }
                _ => {}
            }
        }
    });

    Ok(())
}

/// Kills the running worker without reporting the exit as a crash. Called on app exit — the
/// shell plugin only reaps children spawned from JS, so a Rust-spawned sidecar would outlive
/// the window otherwise.
pub fn stop_worker<R: Runtime>(app: &AppHandle<R>) {
    let bridge = app.state::<Arc<WorkerBridge>>().inner().clone();
    bridge.generation.fetch_add(1, Ordering::SeqCst);

    let child = bridge.child.lock().unwrap().take();
    if let Some(child) = child {
        let _ = child.kill();
    }
}

fn restart_worker<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let bridge = app.state::<Arc<WorkerBridge>>().inner().clone();
    stop_worker(app);

    // The senders are dropped with the map, so every in-flight request resolves as a closed
    // connection instead of hanging until the window is reloaded.
    let pending = bridge.pending.clone();
    tauri::async_runtime::block_on(async move { pending.lock().await.clear() });

    spawn_worker(app)?;
    let _ = app.emit("worker:restarted", json!({}));
    Ok(())
}

fn modified_at(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).ok()?.modified().ok()
}

/// Dev only: `scripts/dev.mjs` rebuilds the bundle on change (esbuild watch) and sets
/// `SCANNER_WORKER_WATCH`, so a worker edit restarts the worker process without restarting
/// the app. Polling avoids pulling a file-watching crate into the shipped binary.
pub fn watch_worker_bundle<R: Runtime>(app: &AppHandle<R>) {
    if std::env::var("SCANNER_WORKER_WATCH").unwrap_or_default() != "1" {
        return;
    }
    let Some(bundle) = dev_bundle_path() else {
        return;
    };

    let app = app.clone();
    std::thread::spawn(move || {
        let mut last = modified_at(&bundle);
        loop {
            std::thread::sleep(Duration::from_millis(700));
            let current = modified_at(&bundle);
            if current == last {
                continue;
            }

            // esbuild writes the bundle in chunks; wait for the size to settle before restarting.
            std::thread::sleep(Duration::from_millis(400));
            let settled = modified_at(&bundle);
            if settled != current {
                continue;
            }

            last = settled;
            eprintln!("[dev] worker bundle changed — restarting the worker");
            if let Err(error) = restart_worker(&app) {
                eprintln!("[dev] worker restart failed: {error}");
            }
        }
    });
}
