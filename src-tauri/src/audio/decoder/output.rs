use super::*;

const STANDARD_SAMPLE_RATES: &[u32] = &[
    8_000, 11_025, 12_000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000, 64_000, 88_200, 96_000,
    128_000, 176_400, 192_000, 352_800, 384_000, 705_600, 768_000,
];
const MAX_REPORTED_SAMPLE_RATE: u32 = 768_000;

fn collect_supported_sample_rates(min_rate: u32, max_rate: u32, out: &mut Vec<u32>) {
    if min_rate > max_rate {
        return;
    }
    for &rate in STANDARD_SAMPLE_RATES {
        if (min_rate..=max_rate).contains(&rate) {
            out.push(rate);
        }
    }
    // Preserve unusual device endpoints when they are plausible audio rates,
    // e.g. a device that only supports 50 kHz or 100 kHz.
    for rate in [min_rate, max_rate] {
        if rate > 0 && rate <= MAX_REPORTED_SAMPLE_RATE {
            out.push(rate);
        }
    }
}

/// List available output devices
pub fn list_output_devices() -> Result<Vec<OutputDevice>> {
    let host = cpal::default_host();
    let devices = host.output_devices()?;
    let default_device = host.default_output_device();
    let default_name = default_device.as_ref().and_then(|d| d.name().ok());

    let mut result = Vec::new();
    for device in devices {
        let name = device.name().unwrap_or_else(|_| "Unknown".to_string());
        let is_default = default_name.as_ref() == Some(&name);

        let mut sample_rates = Vec::new();
        let mut max_channels = 0;
        if let Ok(configs) = device.supported_output_configs() {
            for config in configs {
                max_channels = max_channels.max(config.channels());
                let min_rate = config.min_sample_rate().0;
                let max_rate = config.max_sample_rate().0;
                collect_supported_sample_rates(min_rate, max_rate, &mut sample_rates);
            }
        }
        sample_rates.sort_unstable();
        sample_rates.dedup();

        result.push(OutputDevice {
            id: name.clone(),
            name,
            is_default,
            sample_rates,
            max_channels,
        });
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn huge_sample_rate_range_stays_bounded() {
        let mut rates = Vec::new();
        collect_supported_sample_rates(4_000, u32::MAX, &mut rates);
        rates.sort_unstable();
        rates.dedup();

        assert!(rates.len() <= STANDARD_SAMPLE_RATES.len() + 1);
        assert!(rates.contains(&48_000));
        assert!(rates.contains(&4_000));
        assert!(!rates.contains(&u32::MAX));
        assert!(rates.iter().all(|rate| *rate <= MAX_REPORTED_SAMPLE_RATE));
    }

    #[test]
    fn normal_sample_rate_range_keeps_endpoints_and_standard_rates() {
        let mut rates = Vec::new();
        collect_supported_sample_rates(44_100, 50_000, &mut rates);
        rates.sort_unstable();
        rates.dedup();

        assert_eq!(rates, vec![44_100, 48_000, 50_000]);
    }
}
