//! LAN playback stub — real implementation discovers Stars instances on the
//! local network via mdns when the `lan-playback` feature is on.

pub async fn discover() -> Result<Vec<String>, String> {
    Err("LAN playback is not yet implemented".to_string())
}
