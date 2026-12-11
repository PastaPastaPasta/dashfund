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
    pub fn from_bytes(bytes: &[u8; MEMO_SIZE]) -> Self {
        let kind = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        let mut payload = [0u8; MEMO_PAYLOAD_SIZE];
        payload.copy_from_slice(&bytes[4..]);
        let all_zero = payload.iter().all(|&byte| byte == 0);
        match kind {
            KIND_EMPTY if all_zero => Memo::Empty,
            KIND_TEXT => {
                let end = payload.iter().rposition(|&b| b != 0).map_or(0, |i| i + 1);
                match std::str::from_utf8(&payload[..end]) {
                    Ok(text) if !text.is_empty() && !text.contains('\0') => {
                        Memo::Text(text.to_string())
                    }
                    _ => Memo::Other { kind, payload },
                }
            }
            KIND_PAYMENT_REF if !all_zero => Memo::Reference(payload),
            _ => Memo::Other { kind, payload },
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
