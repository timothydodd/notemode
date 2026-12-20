//! Text encodings, as the old `TextFileIO` handled them: a file is saved in the encoding it was read
//! with (BOM or not, UTF-16/32, legacy ANSI). New files are UTF-8 without a BOM.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextEncoding {
    #[serde(rename = "UTF-8")]
    Utf8,
    #[serde(rename = "UTF-8 BOM")]
    Utf8Bom,
    #[serde(rename = "UTF-16 LE")]
    Utf16Le,
    #[serde(rename = "UTF-16 BE")]
    Utf16Be,
    #[serde(rename = "UTF-32")]
    Utf32Le,
    #[serde(rename = "Windows-1252")]
    Windows1252,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EncodeError {
    /// The text has characters the target encoding can't store (only Windows-1252).
    Unrepresentable { encoding: TextEncoding, example: char },
}

impl std::fmt::Display for EncodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EncodeError::Unrepresentable { encoding, example } => write!(
                f,
                "The text contains characters {} can't store (such as '{}'). Choose UTF-8 from the encoding menu in the status bar, then save again.",
                encoding.display_name(),
                example
            ),
        }
    }
}

impl std::error::Error for EncodeError {}

impl TextEncoding {
    pub fn display_name(self) -> &'static str {
        match self {
            TextEncoding::Utf8 => "UTF-8",
            TextEncoding::Utf8Bom => "UTF-8 BOM",
            TextEncoding::Utf16Le => "UTF-16 LE",
            TextEncoding::Utf16Be => "UTF-16 BE",
            TextEncoding::Utf32Le => "UTF-32",
            TextEncoding::Windows1252 => "Windows-1252",
        }
    }

    fn bom(self) -> &'static [u8] {
        match self {
            TextEncoding::Utf8Bom => &[0xEF, 0xBB, 0xBF],
            TextEncoding::Utf16Le => &[0xFF, 0xFE],
            TextEncoding::Utf16Be => &[0xFE, 0xFF],
            TextEncoding::Utf32Le => &[0xFF, 0xFE, 0x00, 0x00],
            TextEncoding::Utf8 | TextEncoding::Windows1252 => &[],
        }
    }

    /// Picks the encoding from the BOM, else UTF-8 when the bytes are valid UTF-8, else
    /// Windows-1252 (what non-UTF-8 text files almost always are). Returns the BOM length too.
    pub fn detect(bytes: &[u8]) -> (TextEncoding, usize) {
        if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            (TextEncoding::Utf8Bom, 3)
        } else if bytes.starts_with(&[0xFF, 0xFE, 0x00, 0x00]) {
            (TextEncoding::Utf32Le, 4)
        } else if bytes.starts_with(&[0xFF, 0xFE]) {
            (TextEncoding::Utf16Le, 2)
        } else if bytes.starts_with(&[0xFE, 0xFF]) {
            (TextEncoding::Utf16Be, 2)
        } else if std::str::from_utf8(bytes).is_ok() {
            (TextEncoding::Utf8, 0)
        } else {
            (TextEncoding::Windows1252, 0)
        }
    }

    /// Detects and decodes. Invalid sequences inside a BOM-marked file become U+FFFD.
    pub fn decode(bytes: &[u8]) -> (String, TextEncoding) {
        let (enc, bom) = Self::detect(bytes);
        let body = &bytes[bom..];
        let text = match enc {
            TextEncoding::Utf8 | TextEncoding::Utf8Bom => String::from_utf8_lossy(body).into_owned(),
            TextEncoding::Utf16Le => encoding_rs::UTF_16LE.decode_without_bom_handling(body).0.into_owned(),
            TextEncoding::Utf16Be => encoding_rs::UTF_16BE.decode_without_bom_handling(body).0.into_owned(),
            TextEncoding::Windows1252 => encoding_rs::WINDOWS_1252.decode_without_bom_handling(body).0.into_owned(),
            TextEncoding::Utf32Le => body
                .chunks(4)
                .map(|c| {
                    let mut b = [0u8; 4];
                    b[..c.len()].copy_from_slice(c);
                    char::from_u32(u32::from_le_bytes(b)).unwrap_or('\u{FFFD}')
                })
                .collect(),
        };
        (text, enc)
    }

    /// BOM + encoded text. Fails rather than silently replacing characters.
    pub fn encode(self, text: &str) -> Result<Vec<u8>, EncodeError> {
        let mut out = self.bom().to_vec();
        match self {
            TextEncoding::Utf8 | TextEncoding::Utf8Bom => out.extend_from_slice(text.as_bytes()),
            TextEncoding::Utf16Le => text.encode_utf16().for_each(|u| out.extend_from_slice(&u.to_le_bytes())),
            TextEncoding::Utf16Be => text.encode_utf16().for_each(|u| out.extend_from_slice(&u.to_be_bytes())),
            TextEncoding::Utf32Le => text.chars().for_each(|c| out.extend_from_slice(&(c as u32).to_le_bytes())),
            TextEncoding::Windows1252 => {
                // encoding_rs would write unmappable characters as HTML entities; refuse instead.
                let (bytes, _, had_errors) = encoding_rs::WINDOWS_1252.encode(text);
                if had_errors {
                    let example = text
                        .chars()
                        .find(|c| {
                            let mut buf = [0u8; 4];
                            encoding_rs::WINDOWS_1252.encode(c.encode_utf8(&mut buf)).2
                        })
                        .unwrap_or('?');
                    return Err(EncodeError::Unrepresentable { encoding: self, example });
                }
                out.extend_from_slice(&bytes);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_boms_and_fallbacks() {
        assert_eq!(TextEncoding::detect(b"plain"), (TextEncoding::Utf8, 0));
        assert_eq!(TextEncoding::detect(&[0xEF, 0xBB, 0xBF, b'a']), (TextEncoding::Utf8Bom, 3));
        assert_eq!(TextEncoding::detect(&[0xFF, 0xFE, b'a', 0]), (TextEncoding::Utf16Le, 2));
        assert_eq!(TextEncoding::detect(&[0xFE, 0xFF, 0, b'a']), (TextEncoding::Utf16Be, 2));
        assert_eq!(TextEncoding::detect(&[0xFF, 0xFE, 0, 0]), (TextEncoding::Utf32Le, 4));
        assert_eq!(TextEncoding::detect(&[b'c', b'a', b'f', 0xE9]), (TextEncoding::Windows1252, 0));
        assert_eq!(TextEncoding::detect(b""), (TextEncoding::Utf8, 0));
    }

    #[test]
    fn round_trips_every_encoding() {
        let text = "héllo wörld\r\n€ 1";
        for enc in [
            TextEncoding::Utf8,
            TextEncoding::Utf8Bom,
            TextEncoding::Utf16Le,
            TextEncoding::Utf16Be,
            TextEncoding::Utf32Le,
            TextEncoding::Windows1252,
        ] {
            let bytes = enc.encode(text).unwrap();
            let (back, detected) = TextEncoding::decode(&bytes);
            assert_eq!(back, text, "{enc:?}");
            // Windows-1252 text that happens to be ASCII-only would detect as UTF-8; this one isn't.
            assert_eq!(detected, enc, "{enc:?}");
        }
    }

    #[test]
    fn windows_1252_refuses_unmappable_characters() {
        let err = TextEncoding::Windows1252.encode("ok 日本").unwrap_err();
        assert_eq!(err, EncodeError::Unrepresentable { encoding: TextEncoding::Windows1252, example: '日' });
    }

    #[test]
    fn serializes_to_display_names() {
        assert_eq!(serde_json::to_string(&TextEncoding::Utf16Le).unwrap(), "\"UTF-16 LE\"");
        let e: TextEncoding = serde_json::from_str("\"Windows-1252\"").unwrap();
        assert_eq!(e, TextEncoding::Windows1252);
    }
}
