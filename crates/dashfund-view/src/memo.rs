pub const MEMO_SIZE: usize = 36;
pub const MEMO_PAYLOAD_SIZE: usize = 32;

const KIND_EMPTY: u32 = 0;
const KIND_TEXT: u32 = 1;
const KIND_PAYMENT_REF: u32 = 2;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Memo {
    Empty,
    Text(String),
    Reference([u8; MEMO_PAYLOAD_SIZE]),
    Other { kind: u32, payload: [u8; MEMO_PAYLOAD_SIZE] },
}

impl Memo {
    /// Decodes the 36 bytes as Platform lays them out: a little-endian kind, then 32 bytes.
    /// Wallets that predate that layout write plain text across all 36 bytes; such a memo
    /// has no valid kind and reads as text.
    pub fn from_bytes(bytes: &[u8; MEMO_SIZE]) -> Self {
        let kind = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        let mut payload = [0u8; MEMO_PAYLOAD_SIZE];
        payload.copy_from_slice(&bytes[4..]);
        let all_zero = payload.iter().all(|&byte| byte == 0);
        match kind {
            KIND_EMPTY if all_zero => Memo::Empty,
            KIND_TEXT => match printable_text(&payload) {
                Some(text) => Memo::Text(text),
                None => Memo::Other { kind, payload },
            },
            KIND_PAYMENT_REF if !all_zero => Memo::Reference(payload),
            _ => match printable_text(bytes) {
                Some(text) => Memo::Text(text),
                None => Memo::Other { kind, payload },
            },
        }
    }

    pub fn to_bytes(&self) -> [u8; MEMO_SIZE] {
        let mut out = [0u8; MEMO_SIZE];
        let (kind, payload) = match self {
            Memo::Empty => (KIND_EMPTY, [0u8; MEMO_PAYLOAD_SIZE]),
            Memo::Text(text) => {
                let mut payload = [0u8; MEMO_PAYLOAD_SIZE];
                let bytes = text.as_bytes();
                let len = bytes.len().min(MEMO_PAYLOAD_SIZE);
                payload[..len].copy_from_slice(&bytes[..len]);
                (KIND_TEXT, payload)
            }
            Memo::Reference(payload) => (KIND_PAYMENT_REF, *payload),
            Memo::Other { kind, payload } => (*kind, *payload),
        };
        out[..4].copy_from_slice(&kind.to_le_bytes());
        out[4..].copy_from_slice(&payload);
        out
    }
}

/// The text zero-padded `bytes` hold, when they are UTF-8 without control characters.
fn printable_text(bytes: &[u8]) -> Option<String> {
    let end = bytes.iter().rposition(|&b| b != 0).map_or(0, |i| i + 1);
    let text = std::str::from_utf8(&bytes[..end]).ok()?.trim();
    (!text.is_empty() && !text.chars().any(char::is_control)).then(|| text.to_string())
}
