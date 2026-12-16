use std::path::{Path, PathBuf};

const APP_DIR: &str = "stars";
const LEGACY_APP_DIR: &str = "astra";

#[allow(dead_code)]
pub fn data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(APP_DIR)
}

pub fn cache_dir() -> PathBuf {
    dirs::cache_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DIR)
}

pub fn migrate_legacy_dirs() {
    if let Some(base) = dirs::data_dir() {
        migrate_dir(&base);
    }
    if let Some(base) = dirs::cache_dir() {
        migrate_dir(&base);
    }
}

fn migrate_dir(base: &Path) {
    let legacy = base.join(LEGACY_APP_DIR);
    let current = base.join(APP_DIR);
    if legacy.is_dir() && !current.exists() {
        let _ = std::fs::rename(legacy, current);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn migrates_legacy_app_directory() -> anyhow::Result<()> {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
        let base = std::env::temp_dir().join(format!(
            "stars-paths-test-{unique}-{}",
            std::process::id()
        ));
        let legacy = base.join(LEGACY_APP_DIR);
        fs::create_dir_all(&legacy)?;
        fs::write(legacy.join("library.db"), b"legacy")?;

        migrate_dir(&base);

        assert!(!legacy.exists());
        assert_eq!(
            fs::read(base.join(APP_DIR).join("library.db"))?,
            b"legacy".to_vec()
        );
        fs::remove_dir_all(base)?;
        Ok(())
    }
}
