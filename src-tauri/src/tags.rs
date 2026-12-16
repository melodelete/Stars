use std::path::Path;

use id3::{Tag, TagLike};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag as LoftyTag};

/// ReplayGain values embedded in a file. All values are optional because
/// players must leave untagged tracks unchanged.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ReplayGain {
    pub track_gain_db: Option<f32>,
    pub album_gain_db: Option<f32>,
    pub track_peak: Option<f32>,
    pub album_peak: Option<f32>,
}

impl ReplayGain {
    pub fn gain_db(&self, album: bool) -> Option<f32> {
        if album {
            self.album_gain_db.or(self.track_gain_db)
        } else {
            self.track_gain_db
        }
    }

    pub fn peak(&self, album: bool) -> Option<f32> {
        if album {
            self.album_peak.or(self.track_peak)
        } else {
            self.track_peak
        }
    }

    fn merge_missing(&mut self, other: Self) {
        self.track_gain_db = self.track_gain_db.or(other.track_gain_db);
        self.album_gain_db = self.album_gain_db.or(other.album_gain_db);
        self.track_peak = self.track_peak.or(other.track_peak);
        self.album_peak = self.album_peak.or(other.album_peak);
    }
}

fn parse_gain_db(value: &str) -> Option<f32> {
    let number = value.split_whitespace().next()?;
    number.parse::<f32>().ok().filter(|value| value.is_finite())
}

fn parse_peak(value: &str) -> Option<f32> {
    let number = value.split_whitespace().next()?;
    number
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite() && *value >= 0.0)
}

fn replay_gain_from_tag(tag: &lofty::tag::Tag) -> ReplayGain {
    ReplayGain {
        track_gain_db: tag
            .get_string(&ItemKey::ReplayGainTrackGain)
            .and_then(parse_gain_db),
        album_gain_db: tag
            .get_string(&ItemKey::ReplayGainAlbumGain)
            .and_then(parse_gain_db),
        track_peak: tag
            .get_string(&ItemKey::ReplayGainTrackPeak)
            .and_then(parse_peak),
        album_peak: tag
            .get_string(&ItemKey::ReplayGainAlbumPeak)
            .and_then(parse_peak),
    }
}

/// Read only the ReplayGain tags. Kept separate from `read_tags` so enabling
/// normalization does not pull artwork or lyrics into memory on every play.
pub fn read_replay_gain(path: &Path) -> ReplayGain {
    let Ok(tagged_file) = (|| -> anyhow::Result<_> {
        let probe = Probe::open(path)?;
        let probe = probe.guess_file_type()?;
        Ok(probe.read()?)
    })() else {
        return ReplayGain::default();
    };

    let mut gain = ReplayGain::default();
    for tag in tagged_file.tags() {
        gain.merge_missing(replay_gain_from_tag(tag));
    }
    gain
}

/// Parsed metadata from an audio file.
#[derive(Clone, Debug, Default)]
pub struct TrackMeta {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub year: Option<String>,
    pub track_no: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_no: Option<u32>,
    pub disc_total: Option<u32>,
    /// Embedded cover art (MIME type + raw picture bytes).
    pub art: Option<(String, Vec<u8>)>,
    /// Embedded unsynchronised lyrics (description, text).
    pub lyrics: Option<(String, String)>,
}

/// Editable text/number fields written back to an audio file's primary tag.
#[derive(Clone, Debug, Default)]
pub struct TagMetadataEdit {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub year: Option<u32>,
    pub track_no: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_no: Option<u32>,
    pub disc_total: Option<u32>,
}

fn clean_tag_text(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

/// Write editable metadata fields to the file's primary tag.
pub fn write_tags(path: &Path, edit: &TagMetadataEdit) -> anyhow::Result<()> {
    let mut tagged_file = Probe::open(path)?.guess_file_type()?.read()?;
    let primary_type = tagged_file.primary_tag_type();
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(LoftyTag::new(primary_type));
    }
    let tag = tagged_file
        .primary_tag_mut()
        .ok_or_else(|| anyhow::anyhow!("This file format does not support editable tags"))?;

    match clean_tag_text(edit.title.as_deref()) {
        Some(value) => tag.set_title(value),
        None => tag.remove_key(&ItemKey::TrackTitle),
    }
    match clean_tag_text(edit.artist.as_deref()) {
        Some(value) => tag.set_artist(value),
        None => tag.remove_key(&ItemKey::TrackArtist),
    }
    match clean_tag_text(edit.album.as_deref()) {
        Some(value) => tag.set_album(value),
        None => tag.remove_key(&ItemKey::AlbumTitle),
    }
    match clean_tag_text(edit.album_artist.as_deref()) {
        Some(value) => {
            tag.insert_text(ItemKey::AlbumArtist, value);
        }
        None => tag.remove_key(&ItemKey::AlbumArtist),
    }
    match clean_tag_text(edit.genre.as_deref()) {
        Some(value) => tag.set_genre(value),
        None => tag.remove_key(&ItemKey::Genre),
    }
    match edit.year {
        Some(year) => tag.set_year(year),
        None => tag.remove_key(&ItemKey::RecordingDate),
    }
    match edit.track_no {
        Some(number) => tag.set_track(number),
        None => tag.remove_key(&ItemKey::TrackNumber),
    }
    match edit.track_total {
        Some(total) => tag.set_track_total(total),
        None => tag.remove_key(&ItemKey::TrackTotal),
    }
    match edit.disc_no {
        Some(number) => tag.set_disk(number),
        None => tag.remove_key(&ItemKey::DiscNumber),
    }
    match edit.disc_total {
        Some(total) => tag.set_disk_total(total),
        None => tag.remove_key(&ItemKey::DiscTotal),
    }

    tagged_file.save_to_path(path, WriteOptions::default())?;
    Ok(())
}

/// Read supported audio tags, preferring the format's primary tag.
pub fn read_tags(path: &Path) -> anyhow::Result<TrackMeta> {
    let lofty_meta = read_lofty_tags(path);
    let id3_meta = read_id3_tags(path);

    match (lofty_meta, id3_meta) {
        (Ok(mut meta), Ok(id3_meta)) => {
            merge_missing(&mut meta, id3_meta);
            Ok(meta)
        }
        (Ok(meta), Err(_)) => Ok(meta),
        (Err(_), Ok(meta)) => Ok(meta),
        (Err(lofty_error), Err(_)) => Err(lofty_error),
    }
}

fn read_lofty_tags(path: &Path) -> anyhow::Result<TrackMeta> {
    let tagged_file = Probe::open(path)?.guess_file_type()?.read()?;
    let primary = tagged_file.primary_tag();
    let mut meta = primary.map(meta_from_lofty_tag).unwrap_or_default();
    for tag in tagged_file.tags() {
        if primary.is_some_and(|primary_tag| std::ptr::eq(primary_tag, tag)) {
            continue;
        }
        merge_missing(&mut meta, meta_from_lofty_tag(tag));
    }
    Ok(meta)
}

fn meta_from_lofty_tag(tag: &lofty::tag::Tag) -> TrackMeta {
    let art = tag.pictures().iter().find_map(|picture| {
        let data = picture.data();
        if data.is_empty() || data.len() > 4_000_000 {
            return None;
        }
        let mime = picture
            .mime_type()
            .map(|mime| mime.as_str().to_string())
            .unwrap_or_else(|| "image/jpeg".to_string());
        Some((mime, data.to_vec()))
    });

    TrackMeta {
        title: tag
            .title()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.into_owned()),
        artist: tag
            .artist()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.into_owned()),
        album_artist: tag.get_string(&ItemKey::AlbumArtist).map(str::to_string),
        album: tag
            .album()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.into_owned()),
        genre: tag
            .genre()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.into_owned()),
        year: tag
            .get_string(&ItemKey::RecordingDate)
            .and_then(parse_year)
            .or_else(|| tag.get_string(&ItemKey::Year).and_then(parse_year))
            .or_else(|| {
                tag.get_string(&ItemKey::OriginalReleaseDate)
                    .and_then(parse_year)
            })
            .or_else(|| tag.year().map(|value| value.to_string())),
        track_no: tag.track(),
        track_total: tag.track_total(),
        disc_no: tag.disk(),
        disc_total: tag.disk_total(),
        art,
        lyrics: tag
            .get_string(&ItemKey::Lyrics)
            .filter(|text| !text.trim().is_empty())
            .map(|text| (String::new(), text.to_string())),
    }
}

fn read_id3_tags(path: &Path) -> anyhow::Result<TrackMeta> {
    let mut file = std::fs::File::open(path)?;
    let tag = Tag::read_from2(&mut file)?;
    Ok(meta_from_tag(&tag))
}

fn merge_missing(target: &mut TrackMeta, fallback: TrackMeta) {
    target.title = target.title.take().or(fallback.title);
    target.artist = target.artist.take().or(fallback.artist);
    target.album_artist = target.album_artist.take().or(fallback.album_artist);
    target.album = target.album.take().or(fallback.album);
    target.genre = target.genre.take().or(fallback.genre);
    target.year = target.year.take().or(fallback.year);
    target.track_no = target.track_no.or(fallback.track_no);
    target.track_total = target.track_total.or(fallback.track_total);
    target.disc_no = target.disc_no.or(fallback.disc_no);
    target.disc_total = target.disc_total.or(fallback.disc_total);
    target.art = target.art.take().or(fallback.art);
    target.lyrics = target.lyrics.take().or(fallback.lyrics);
}

/// Pull a four-digit year out of common date spellings such as `2019`,
/// `2019-05-24`, and `24-05-2019`.
fn parse_year(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut index = 0;
    while index + 4 <= bytes.len() {
        let candidate = &bytes[index..index + 4];
        let is_year = candidate.iter().all(u8::is_ascii_digit)
            && (index == 0 || !bytes[index - 1].is_ascii_digit())
            && (index + 4 == bytes.len() || !bytes[index + 4].is_ascii_digit());
        if is_year {
            let year = std::str::from_utf8(candidate).ok()?;
            let parsed = year.parse::<u32>().ok()?;
            if (1000..=2999).contains(&parsed) {
                return Some(year.to_string());
            }
        }
        index += 1;
    }
    None
}

fn meta_from_tag(tag: &Tag) -> TrackMeta {
    let mut meta = TrackMeta::default();
    meta.title = tag.title().map(|s| s.to_string());
    meta.artist = tag.artist().map(|s| s.to_string());
    meta.album_artist = tag.album_artist().map(|s| s.to_string());
    meta.album = tag.album().map(|s| s.to_string());
    meta.genre = tag.genre().map(|s| s.to_string());
    meta.year = tag.year().map(|y| y.to_string());

    meta.track_no = tag.track();
    meta.track_total = tag.total_tracks();
    meta.disc_no = tag.disc();
    meta.disc_total = tag.total_discs();

    // Embedded cover art (first APIC frame wins).
    for picture in tag.pictures() {
        if picture.data.len() > 4_000_000 {
            continue; // skip absurdly large embeds
        }
        let mime = picture.mime_type.to_string();
        meta.art = Some((mime, picture.data.clone()));
        break;
    }

    // Embedded lyrics (first non-empty USLT frame wins).
    for lyrics in tag.lyrics() {
        let text = lyrics.text.to_string();
        if !text.trim().is_empty() {
            let desc = lyrics.description.clone();
            meta.lyrics = Some((desc, text));
            break;
        }
    }

    meta
}

/// Try reading a lyrics sidecar next to the audio file.
///
/// XLRC wins over LRC when both exist, matching Astra. The accepted names are
/// `Track.lrc`, `Track.LRC`, `Track.mp3.lrc`, `Track.xlrc`, and their
/// case-insensitive equivalents on case-sensitive filesystems.
pub fn read_lyrics_sidecar(path: &Path) -> Option<(String, &'static str)> {
    let file_name = path.file_name()?.to_string_lossy().into_owned();
    let stem = path.file_stem()?.to_string_lossy().into_owned();

    let xlrc_candidates = [
        path.with_extension("xlrc"),
        path.with_extension("XLRC"),
        path.with_file_name(format!("{stem}.xlrc")),
        path.with_file_name(format!("{stem}.XLRC")),
        path.with_file_name(format!("{file_name}.xlrc")),
        path.with_file_name(format!("{file_name}.XLRC")),
    ];
    let lrc_candidates = [
        path.with_extension("lrc"),
        path.with_extension("LRC"),
        path.with_file_name(format!("{stem}.lrc")),
        path.with_file_name(format!("{stem}.LRC")),
        path.with_file_name(format!("{file_name}.lrc")),
        path.with_file_name(format!("{file_name}.LRC")),
    ];

    for (candidates, format) in [(&xlrc_candidates[..], "xlrc"), (&lrc_candidates[..], "lrc")] {
        for candidate in candidates {
            if let Ok(text) = std::fs::read_to_string(candidate) {
                if !text.trim().is_empty() {
                    return Some((text, format));
                }
            }
        }
    }

    let stem_lower = stem.to_ascii_lowercase();
    let expected = [
        (format!("{stem_lower}.xlrc"), "xlrc"),
        (format!("{stem_lower}.lrc"), "lrc"),
    ];
    if let Some(dir) = path.parent() {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if let Some((_, format)) = expected.iter().find(|(candidate, _)| candidate == &name)
                {
                    if let Ok(text) = std::fs::read_to_string(entry.path()) {
                        if !text.trim().is_empty() {
                            return Some((text, format));
                        }
                    }
                }
            }
        }
    }

    None
}

/// Backwards-compatible LRC-only sidecar reader.
pub fn read_lrc_sidecar(path: &Path) -> Option<String> {
    read_lyrics_sidecar(path).map(|(text, _)| text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn year_parses_from_common_date_formats() {
        assert_eq!(parse_year("2019"), Some("2019".to_string()));
        assert_eq!(parse_year("2019-05-24"), Some("2019".to_string()));
        assert_eq!(parse_year("24-05-2019"), Some("2019".to_string()));
        assert_eq!(parse_year("24/05/1999"), Some("1999".to_string()));
        assert_eq!(parse_year("no date here"), None);
        assert_eq!(parse_year("12345"), None);
    }

    #[test]
    fn replay_gain_values_parse_with_units_and_fallbacks() {
        let gain = ReplayGain {
            track_gain_db: parse_gain_db(" -6.50 dB "),
            album_gain_db: parse_gain_db("-4.25 dB"),
            track_peak: parse_peak("0.987305"),
            album_peak: None,
        };
        assert_eq!(gain.gain_db(false), Some(-6.5));
        assert_eq!(gain.gain_db(true), Some(-4.25));
        assert_eq!(gain.peak(false), Some(0.987305));
        assert_eq!(gain.peak(true), Some(0.987305));

        let track_only = ReplayGain {
            track_gain_db: Some(2.0),
            ..ReplayGain::default()
        };
        assert_eq!(track_only.gain_db(true), Some(2.0));
        assert_eq!(parse_gain_db("not a number"), None);
        assert_eq!(parse_peak("-1"), None);
    }

    #[test]
    fn year_tag_maps_from_vorbis_date() {
        let mut tag = lofty::tag::Tag::new(lofty::tag::TagType::VorbisComments);
        tag.insert_text(ItemKey::RecordingDate, "24-05-2019".to_string());
        assert_eq!(meta_from_lofty_tag(&tag).year, Some("2019".to_string()));
    }

    #[test]
    fn replay_gain_tags_map_to_all_four_fields() {
        let mut tag = lofty::tag::Tag::new(lofty::tag::TagType::VorbisComments);
        tag.insert_text(ItemKey::ReplayGainTrackGain, "-6.50 dB".to_string());
        tag.insert_text(ItemKey::ReplayGainAlbumGain, "-4.25 dB".to_string());
        tag.insert_text(ItemKey::ReplayGainTrackPeak, "0.987305".to_string());
        tag.insert_text(ItemKey::ReplayGainAlbumPeak, "0.991000".to_string());

        let gain = replay_gain_from_tag(&tag);
        assert_eq!(gain.track_gain_db, Some(-6.5));
        assert_eq!(gain.album_gain_db, Some(-4.25));
        assert_eq!(gain.track_peak, Some(0.987305));
        assert_eq!(gain.album_peak, Some(0.991));
    }

    #[test]
    fn metadata_edit_roundtrips_to_file() -> anyhow::Result<()> {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "stars-tags-test-{unique}-{}.dir",
            std::process::id()
        ));
        fs::create_dir_all(&dir)?;
        let audio = dir.join("track.wav");
        let mut wav = Vec::new();
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&44u32.to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8000u32.to_le_bytes());
        wav.extend_from_slice(&8000u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&8u32.to_le_bytes());
        wav.extend_from_slice(&[128u8; 8]);
        fs::write(&audio, wav)?;

        write_tags(
            &audio,
            &TagMetadataEdit {
                title: Some("Edited Title".to_string()),
                artist: Some("Edited Artist".to_string()),
                album: Some("Edited Album".to_string()),
                album_artist: Some("Album Artist".to_string()),
                genre: Some("Electronic".to_string()),
                year: Some(2024),
                track_no: Some(3),
                track_total: Some(12),
                disc_no: Some(2),
                disc_total: Some(2),
            },
        )?;

        let meta = read_tags(&audio)?;
        assert_eq!(meta.title.as_deref(), Some("Edited Title"));
        assert_eq!(meta.artist.as_deref(), Some("Edited Artist"));
        assert_eq!(meta.album.as_deref(), Some("Edited Album"));
        assert_eq!(meta.album_artist.as_deref(), Some("Album Artist"));
        assert_eq!(meta.genre.as_deref(), Some("Electronic"));
        assert_eq!(meta.year.as_deref(), Some("2024"));
        assert_eq!(meta.track_no, Some(3));
        assert_eq!(meta.track_total, Some(12));
        assert_eq!(meta.disc_no, Some(2));
        assert_eq!(meta.disc_total, Some(2));

        fs::remove_dir_all(dir)?;
        Ok(())
    }

    #[test]
    fn lrc_sidecar_is_found_with_variant_names() -> anyhow::Result<()> {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "stars-lyrics-test-{unique}-{}.dir",
            std::process::id()
        ));
        fs::create_dir_all(&dir)?;
        let audio = dir.join("Track.MP3");
        fs::write(&audio, b"not audio")?;
        fs::write(dir.join("Track.LRC"), "[00:01.00]Hello\n[00:02.00]World\n")?;

        assert_eq!(
            read_lrc_sidecar(&audio).as_deref(),
            Some("[00:01.00]Hello\n[00:02.00]World\n")
        );

        fs::remove_dir_all(dir)?;
        Ok(())
    }
}
