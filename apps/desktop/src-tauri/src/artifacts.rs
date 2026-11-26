use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::json;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use crate::worker::WorkerBridge;

const REPORT_EXTENSION: &str = "pdf";
const RESULT_DIR: &str = "result";

/// Destinations the user picked in a native save dialog during this session. The webview can
/// only append to it by going through [`export_artifact`], so a compromised page cannot widen
/// what [`open_artifact`] accepts.
#[derive(Default)]
pub struct ExportRegistry(Mutex<HashSet<PathBuf>>);

impl ExportRegistry {
    fn remember(&self, path: PathBuf) {
        if let Ok(mut paths) = self.0.lock() {
            paths.insert(path);
        }
    }

    fn snapshot(&self) -> HashSet<PathBuf> {
        self.0
            .lock()
            .map(|paths| paths.clone())
            .unwrap_or_default()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Denied {
    NotAReport,
    OutsideAppData,
}

impl Denied {
    fn message(&self) -> &'static str {
        match self {
            Self::NotAReport => "only generated PDF reports can be opened",
            Self::OutsideAppData => {
                "path is neither an audit artifact nor a file exported in this session"
            }
        }
    }
}

fn is_report_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(REPORT_EXTENSION))
}

/// Decides whether a *canonical* path may be handed to the system opener.
///
/// Both arguments must already be resolved: `Path::starts_with` compares components, so an
/// unresolved `<audits>/../../secret.pdf` would pass this check.
pub fn authorize(
    audits_root: &Path,
    exports: &HashSet<PathBuf>,
    requested: &Path,
) -> Result<(), Denied> {
    if !is_report_file(requested) {
        return Err(Denied::NotAReport);
    }
    if requested.starts_with(audits_root) || exports.contains(requested) {
        return Ok(());
    }
    Err(Denied::OutsideAppData)
}

/// Resolves symlinks and `..` before applying [`authorize`], so the guard sees the file the
/// operating system would actually open.
pub fn authorize_existing(
    audits_root: &Path,
    exports: &HashSet<PathBuf>,
    requested: &Path,
) -> Result<PathBuf, String> {
    let resolved = std::fs::canonicalize(requested)
        .map_err(|error| format!("cannot resolve {}: {error}", requested.display()))?;
    // A missing audits directory cannot contain anything, so the unresolved path is a safe
    // stand-in: nothing canonical will ever start with it.
    let root = std::fs::canonicalize(audits_root).unwrap_or_else(|_| audits_root.to_path_buf());

    authorize(&root, exports, &resolved)
        .map(|()| resolved)
        .map_err(|denied| denied.message().to_string())
}

fn result_root<R: Runtime>(_app: &AppHandle<R>) -> Result<PathBuf, String> {
    std::env::var("SCANNER_RESULT_DIR")
        .map(PathBuf::from)
        .or_else(|_| std::env::current_dir().map(|dir| dir.join(RESULT_DIR)))
        .map_err(|error| format!("cannot resolve the result directory: {error}"))
}

async fn worker_pdf_path(
    bridge: &WorkerBridge,
    audit_id: &str,
    destination: Option<&Path>,
) -> Result<PathBuf, String> {
    let params = match destination {
        None => json!({ "auditId": audit_id }),
        Some(path) => json!({ "auditId": audit_id, "destinationPath": path.to_string_lossy() }),
    };

    let value = bridge.request("report.export", params).await?;
    value
        .get("pdfPath")
        .and_then(|path| path.as_str())
        .map(PathBuf::from)
        .ok_or_else(|| "worker returned no report path".to_string())
}

/// Opens a generated report with the system viewer.
///
/// The opener plugin's own `open_path` command is deliberately not exposed to the webview: its
/// scope is a static glob, while the set of paths this app may open includes the destinations
/// the user chose at runtime.
#[tauri::command]
pub async fn open_artifact(
    app: AppHandle,
    exports: State<'_, ExportRegistry>,
    path: String,
) -> Result<(), String> {
    let root = result_root(&app)?;
    authorize_existing(&root, &exports.snapshot(), Path::new(&path))?;

    // The caller's path is opened rather than the canonical one: on Windows canonicalization
    // yields a `\\?\` verbatim path that shell handlers reject.
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|error| error.to_string())
}

/// Renders the report if needed, asks the user where to put a copy and remembers that choice.
#[tauri::command]
pub async fn export_artifact(
    app: AppHandle,
    bridge: State<'_, Arc<WorkerBridge>>,
    exports: State<'_, ExportRegistry>,
    audit_id: String,
    suggested_name: String,
) -> Result<Option<String>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(suggested_name)
        .add_filter("PDF", &[REPORT_EXTENSION])
        .save_file(move |choice| {
            let _ = tx.send(choice);
        });

    let Some(choice) = rx.await.map_err(|_| "save dialog was closed".to_string())? else {
        return Ok(None);
    };
    let destination = choice.into_path().map_err(|error| error.to_string())?;

    let written = worker_pdf_path(&bridge, &audit_id, Some(&destination)).await?;
    let resolved = std::fs::canonicalize(&written).unwrap_or(written);
    exports.remember(resolved.clone());

    Ok(Some(resolved.to_string_lossy().to_string()))
}

/// Returns the in-app report path, rendering it on first use.
#[tauri::command]
pub async fn audit_pdf_path(
    bridge: State<'_, Arc<WorkerBridge>>,
    audit_id: String,
) -> Result<String, String> {
    let path = worker_pdf_path(&bridge, &audit_id, None).await?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(paths: &[&str]) -> HashSet<PathBuf> {
        paths.iter().map(PathBuf::from).collect()
    }

    #[test]
    fn accepts_a_report_inside_the_audits_directory() {
        let root = Path::new("/data/app/audits");
        let file = Path::new("/data/app/audits/01ABC/report.pdf");
        assert_eq!(authorize(root, &HashSet::new(), file), Ok(()));
    }

    #[test]
    fn rejects_a_path_outside_the_audits_directory() {
        let root = Path::new("/data/app/audits");
        assert_eq!(
            authorize(root, &HashSet::new(), Path::new("/etc/secret.pdf")),
            Err(Denied::OutsideAppData)
        );
    }

    #[test]
    fn rejects_a_sibling_directory_with_a_shared_prefix() {
        let root = Path::new("/data/app/audits");
        assert_eq!(
            authorize(root, &HashSet::new(), Path::new("/data/app/audits-backup/report.pdf")),
            Err(Denied::OutsideAppData)
        );
    }

    #[test]
    fn rejects_non_pdf_files_inside_the_audits_directory() {
        let root = Path::new("/data/app/audits");
        assert_eq!(
            authorize(root, &HashSet::new(), Path::new("/data/app/audits/01ABC/audit.json")),
            Err(Denied::NotAReport)
        );
    }

    #[test]
    fn accepts_a_destination_the_user_picked_in_this_session() {
        let root = Path::new("/data/app/audits");
        let exported = Path::new("/home/user/Documents/seo-audit.pdf");
        assert_eq!(authorize(root, &set(&["/home/user/Documents/seo-audit.pdf"]), exported), Ok(()));
        assert_eq!(
            authorize(root, &HashSet::new(), exported),
            Err(Denied::OutsideAppData)
        );
    }

    /// The regression this module exists for: `Path::starts_with` alone would accept a
    /// traversal that escapes the app data directory.
    #[test]
    fn rejects_traversal_out_of_the_audits_directory() {
        let base = std::env::temp_dir().join(format!("scanner-guard-{}", std::process::id()));
        let root = base.join("audits");
        std::fs::create_dir_all(root.join("01ABC")).unwrap();
        std::fs::write(base.join("elsewhere.pdf"), b"%PDF-1.4").unwrap();
        std::fs::write(root.join("01ABC").join("report.pdf"), b"%PDF-1.4").unwrap();

        let inside = root.join("01ABC").join("report.pdf");
        assert!(authorize_existing(&root, &HashSet::new(), &inside).is_ok());

        let escaping = root.join("01ABC").join("..").join("..").join("elsewhere.pdf");
        assert!(authorize_existing(&root, &HashSet::new(), &escaping).is_err());

        std::fs::remove_dir_all(&base).ok();
    }
}
