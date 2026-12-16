use anyhow::{Context, Result};

const SERVICE: &str = "com.stars.media-server";
const LEGACY_SERVICE: &str = "com.tastra.media-server";

fn entry_for(service: &str, server_id: i64) -> Result<keyring::Entry> {
    keyring::Entry::new(service, &format!("server-{server_id}"))
        .context("The operating system keychain is not available.")
}

fn entry(server_id: i64) -> Result<keyring::Entry> {
    entry_for(SERVICE, server_id)
}

fn legacy_entry(server_id: i64) -> Result<keyring::Entry> {
    entry_for(LEGACY_SERVICE, server_id)
}

pub fn store(server_id: i64, secret: &str) -> Result<()> {
    entry(server_id)?
        .set_password(secret)
        .context("Could not save the media server credential in the system keychain.")?;
    if let Ok(legacy) = legacy_entry(server_id) {
        let _ = legacy.delete_credential();
    }
    Ok(())
}

pub fn load(server_id: i64) -> Result<String> {
    let current = entry(server_id)?;
    match current.get_password() {
        Ok(secret) => Ok(secret),
        Err(error) => {
            if let Ok(legacy) = legacy_entry(server_id) {
                if let Ok(secret) = legacy.get_password() {
                    let _ = current.set_password(&secret);
                    let _ = legacy.delete_credential();
                    return Ok(secret);
                }
            }
            Err(error)
                .context("Could not read the media server credential from the system keychain.")
        }
    }
}

pub fn delete(server_id: i64) {
    if let Ok(entry) = entry(server_id) {
        let _ = entry.delete_credential();
    }
    if let Ok(entry) = legacy_entry(server_id) {
        let _ = entry.delete_credential();
    }
}
